import type { ImageDoc } from '../types';
import type { Rect } from '../canvas';

export const prompts = {
  continue: [
    'Vẽ tiếp những phần còn thiếu theo nét phác và bố cục của tôi.',
    'Complete the missing parts following my sketch and composition.',
  ],
  ink: ['Làm mượt đường viền, sửa nét run và giữ dáng gốc.', 'Clean shaky outlines, preserving the silhouette.'],
  color: [
    'Tô màu hài hòa, giữ lại các đường nét chính và nền trong suốt.',
    'Add harmonious colors, preserving outlines and transparency.',
  ],
  detail: [
    'Thêm chi tiết, bóng và điểm sáng theo hướng ánh sáng của tranh.',
    'Refine details, shadows and highlights with consistent lighting.',
  ],
  edit: ['Sửa theo yêu cầu của tôi.', 'Edit as requested.'],
  expression: [
    'Tạo biểu cảm mới cho nhân vật, giữ nguyên trang phục và dáng.',
    'Give the character a new expression, preserving outfit and pose.',
  ],
  outfit: [
    'Thiết kế trang phục khác cho nhân vật, giữ nguyên khuôn mặt và dáng.',
    'Design another outfit, preserving face and pose.',
  ],
  parts: [
    'Tách nhân vật thành các lớp đầu, thân, tay, chân phù hợp. Gắn xương 2D và giữ tư thế gốc.',
    'Split the character into named head, torso and limb layers. Rig it in 2D and preserve the original pose.',
  ],
  animate: [
    'Tạo đoạn hoạt hình mới có thể sửa được, dựa trên khung đang xem. Giữ lại khung gốc. Tách bộ phận và gắn xương nếu cần.',
    'Create a new editable animation clip based on the displayed frame. Keep the source frame. Separate parts and rig as needed.',
  ],
  tween: [
    'Dùng hai khung đã chỉ định làm tư thế đầu và cuối. Thêm đoạn chuyển động mới với các dáng trung gian, không sửa hai khung gốc.',
    'Use the two indicated frames as key poses. Append a new transition with intermediate poses. Keep both sources.',
  ],
  views: [
    'Tạo thêm hai khung mới, một nhìn ngang và một nhìn từ sau, cùng tỉ lệ, màu và đường chân. Giữ nguyên khung hiện tại.',
    'Append matching side and rear views in separate new frames. Match proportions, colors and baseline. Keep the original frame.',
  ],
} as const;
export type Intent = keyof typeof prompts;
export const structural = (intent: Intent) => ['animate', 'parts', 'tween', 'views'].includes(intent);

export function drawingRequest(opt: {
  doc: ImageDoc;
  frame: string;
  layer: string;
  intent: Intent;
  detail: string;
  freedom: number;
  preserve: boolean;
  en: boolean;
  region?: Rect;
  mask?: string | null;
  style?: string;
}) {
  const { frame, layer, intent, detail, freedom, preserve, en, region, mask, style } = opt;
  const whole = structural(intent);
  if (whole && region)
    throw new Error(
      en ? 'Clear the selection to change layers or animation.' : 'Bỏ vùng chọn để sửa lớp hoặc chuyển động.',
    );
  const say = (vi: string, english: string) => (en ? english : vi);
  const text = [
    prompts[intent][en ? 1 : 0],
    detail.trim(),
    say('Khung đang xem', 'Current frame') +
      ' ' +
      frame +
      ' · ' +
      say('Lớp đang vẽ', 'Drawing layer') +
      ' ' +
      layer +
      '.',
    region ? say('Chỉ sửa vùng khoanh trên lớp này.', 'Only change the selection in this layer.') : '',
    style ? say('Phong cách mong muốn', 'Requested style') + ' — ' + style : '',
    !whole
      ? say('Mức sáng tạo', 'Creative freedom') +
        ' ' +
        freedom +
        '%. ' +
        (freedom <= 25
          ? say('Chỉ tinh chỉnh nhẹ.', 'Make subtle refinements only.')
          : freedom <= 65
            ? say('Hoàn thiện theo hình dáng có sẵn.', 'Develop the existing shapes.')
            : say('Có thể sáng tạo lại chi tiết.', 'Reimagine the details.'))
      : '',
    preserve
      ? say(
          'Giữ nét đặc trưng, tư thế và bố cục gốc khi phù hợp với yêu cầu.',
          'Keep characteristic lines, pose and layout where compatible with this request.',
        )
      : '',
    opt.doc.design ? say('Giữ nhận dạng theo thiết kế đã khóa.', 'Match the pinned character design.') : '',
  ]
    .filter(Boolean)
    .join('\n');
  return {
    text,
    scope: whole ? undefined : { frame, ...(region ? { layers: [layer], region, ...(mask ? { mask } : {}) } : {}) },
  };
}
