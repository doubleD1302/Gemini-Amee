"""Ảnh thành lưới 3D bằng TripoSG (MIT), chạy hẳn trên máy, không dùng mạng.
python -I image3d.py --home <thư mục TripoSG> --image a.png --out b.glb [--steps 30] [--seed 1] [--depth 8]
Thư mục TripoSG: code/ (mã VAST-AI-Research/TripoSG), weights16/ (trọng số VAST-AI/TripoSG đổi sang float16), venv/.
Mỗi phần chỉ nằm trên GPU lúc dùng (mã hoá ảnh → tạo hình → dựng lưới) để vừa card 8 GB và máy ít RAM. Tiến độ in ra các dòng '@@{json}'."""
import argparse, gc, json, os, struct, sys, time, types
os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1')
a = argparse.ArgumentParser()
for k, t, d in (('home', str, None), ('image', str, None), ('out', str, None), ('steps', int, 30), ('seed', int, 1), ('depth', int, 8)):
    a.add_argument('--' + k, type=t, default=d)
a = a.parse_args()
W = os.path.join(a.home, 'weights16')
sys.path.insert(0, os.path.join(a.home, 'code'))
import numpy as np, torch, trimesh
from PIL import Image
try:
    import diso  # noqa
except ImportError:  # chỉ bộ giải mã nhanh cần diso (phải biên dịch CUDA); ở đây dùng bộ giải mã thường
    sys.modules['diso'] = types.ModuleType('diso'); sys.modules['diso'].DiffDMC = None
from transformers import BitImageProcessor, Dinov2Config, Dinov2Model
from triposg.inference_utils import hierarchical_extract_geometry
from triposg.models.autoencoders.autoencoder_kl_triposg import TripoSGVAEModel
from triposg.models.transformers.triposg_transformer import TripoSGDiTModel
from triposg.schedulers.scheduling_rectified_flow import RectifiedFlowScheduler

if not torch.cuda.is_available(): sys.exit('Không thấy card NVIDIA')
t0 = time.time()
def say(**k): print('@@' + json.dumps(k), flush=True)
def free(): gc.collect(); torch.cuda.empty_cache()
RENAME = (('attention.attention.query', 'attention.q_proj'), ('attention.attention.key', 'attention.k_proj'), ('attention.attention.value', 'attention.v_proj'), ('attention.output.dense', 'attention.o_proj'))

def fill(m, part):
    """Đọc từng tensor đưa thẳng lên GPU, không ánh xạ cả tệp vào RAM."""
    f = next(x for x in os.listdir(os.path.join(W, part)) if x.endswith('.safetensors'))
    have, sd = set(m.state_dict()), {}
    with open(os.path.join(W, part, f), 'rb') as h:
        n = struct.unpack('<Q', h.read(8))[0]
        for k, v in json.loads(h.read(n)).items():
            if k == '__metadata__': continue
            lo, hi = v['data_offsets']; h.seek(8 + n + lo)
            x = np.frombuffer(bytearray(h.read(hi - lo)), {'F16': np.float16, 'F32': np.float32, 'I64': np.int64}[v['dtype']])
            if k not in have:
                for p, q in RENAME: k = k.replace(p, q)
            sd[k] = torch.from_numpy(x).reshape(v['shape']).cuda()
    miss, _ = m.load_state_dict(sd, strict=False, assign=True)
    if miss or any(x.is_meta for x in [*m.parameters(), *m.buffers()]): sys.exit('Thiếu trọng số: ' + str(miss[:3]))
    return m.eval().requires_grad_(False)
def conf(part): return json.load(open(os.path.join(W, part, 'config.json'), encoding='utf8'))

im = Image.open(a.image).convert('RGBA')
ys, xs = np.where(np.array(im)[:, :, 3] > 8)
if not len(xs): sys.exit('Ảnh trống')
im = im.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
s = int(max(im.size) * 1.2)
img = Image.new('RGBA', (s, s), (255, 255, 255, 255)); img.alpha_composite(im, ((s - im.width) // 2, (s - im.height) // 2))

with torch.no_grad():
    say(step='nap')
    with torch.device('meta'): net = Dinov2Model(Dinov2Config.from_pretrained(os.path.join(W, 'image_encoder_dinov2')))
    net = fill(net, 'image_encoder_dinov2')
    px = BitImageProcessor.from_pretrained(os.path.join(W, 'feature_extractor_dinov2'))(img.convert('RGB'), return_tensors='pt').pixel_values
    c = net(px.cuda().half()).last_hidden_state
    c = torch.cat([torch.zeros_like(c), c]); del net; free()

    with torch.device('meta'): net = TripoSGDiTModel.from_config(conf('transformer'))
    net = fill(net, 'transformer')
    sch = RectifiedFlowScheduler.from_pretrained(os.path.join(W, 'scheduler')); sch.set_timesteps(a.steps, device='cuda')
    x = torch.randn((1, 2048, net.config.in_channels), generator=torch.Generator('cuda').manual_seed(a.seed), device='cuda', dtype=torch.float16)
    for i, t in enumerate(sch.timesteps):
        u, v = net(torch.cat([x, x]), t.expand(2), encoder_hidden_states=c, return_dict=False)[0].chunk(2)
        x = sch.step(u + 7.0 * (v - u), t, x, return_dict=False)[0].to(torch.float16)
        say(step='tao', at=i + 1, of=len(sch.timesteps))
    del net, c; free()

    say(step='luoi')
    vae = fill(TripoSGVAEModel.from_config(conf('vae')).half().cuda(), 'vae')
    v, f = hierarchical_extract_geometry(lambda p: vae.decode(x, sampled_points=p).sample, 'cuda', bounds=(-1.005,) * 3 + (1.005,) * 3, dense_octree_depth=min(a.depth, 8), hierarchical_octree_depth=a.depth)[0]
if v is None or not len(f): sys.exit('Không dựng được hình từ ảnh này')
m = trimesh.Trimesh(v, f[:, ::-1] if trimesh.Trimesh(v, f, process=False).volume < 0 else f)
bits = m.split(only_watertight=False)
if len(bits) > 1:  # bỏ mảnh vụn nhỏ hơn 0,5% mảnh lớn nhất
    top = max(len(b.faces) for b in bits); m = trimesh.util.concatenate([b for b in bits if len(b.faces) > top * .005])
m.export(a.out)
say(step='xong', s=round(time.time() - t0, 1), verts=len(m.vertices), faces=len(m.faces), kin=bool(m.is_watertight), vram=round(torch.cuda.max_memory_reserved() / 2**30, 2))
