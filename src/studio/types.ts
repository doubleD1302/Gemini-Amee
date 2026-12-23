// Kiểu dữ liệu của Studio, khớp với desktop/studio/document.cjs và imagedoc.cjs.
import { diagnostic } from './diagnostic';
import type { Kit, KitAsset } from './lab/gameplay';
export type Vec3 = [number, number, number];
export type Src = { kind: string } & Record<string, unknown>;
export type Mod = { id: string; type: string; off?: boolean } & Record<string, unknown>;
export interface Part { id: string; name: string; parent: string | null; t: Vec3; r: Vec3; s: Vec3; material: string | null; src: Src; mods: Mod[]; hidden?: boolean; locked?: boolean; bone?: string }
export interface Material { name: string; color: string; metallic: number; roughness: number; emission: number; alpha: number; texture: string | null }
export interface Bind { part?: string; material?: string; path: string; mul: number; add: number }
export interface Param { id: string; name: string; min: number; max: number; step: number; value: number; bind: Bind[] }
export type Ease = 'linear' | 'smooth' | 'in' | 'out' | 'step' | 'bounce' | 'elastic';
export const EASE: Record<Ease, string> = { linear: 'Đều', smooth: 'Mềm hai đầu', in: 'Nhanh dần', out: 'Chậm dần', step: 'Nhảy bậc', bounce: 'Nảy', elastic: 'Đàn hồi' };
export interface Key { f: number; v: Vec3; ease: Ease }
export interface Track { part?: string; bone?: string; prop: 't' | 'r' | 's'; keys: Key[] }
export interface Clip { id: string; name: string; fps: number; length: number; loop: boolean; tracks: Track[]; events: { f: number; name: string }[] }
export interface Bone { id: string; parent: string | null; head: Vec3; tail: Vec3 }
export interface Rig { template: string; bones: Bone[] }
export interface ModelDoc {
  hour?:number;
  v: 1; id: string; kind: 'model'; name: string; type: string; style: string; notes: string; brief: string; set?: string;
  budget: number; materials: Record<string, Material>; parts: Part[]; params: Param[]; clips: Clip[]; rig: Rig | null;
}
export interface Layer { joint?: import('./anim').Joint; mask?: string; group?: string; groupHidden?: boolean; id: string; name: string; opacity: number; blend: string; hidden?: boolean; locked?: boolean }
export interface Frame { id: string; ms: number; cels: Record<string, string>; event?: string; hitbox?: { x: number; y: number; w: number; h: number } }
export interface WorldMap {cells:number[];seed:number;hour:number;biome:number}
export interface PoseValue { layer:string; angle:number; dx:number; dy:number }
export interface SavedPose { name:string; joints:PoseValue[] }
export interface ImageDoc {
  mapStudio?: import('./lab/mapLayout').StoredMap;
  design?: {blob:string; traits:string; palette:string[]};
  kit?:Kit;
  poses?:SavedPose[];
  world?:WorldMap;
  game?: { states: Partial<Record<'idle'|'walk'|'run'|'jump'|'fall'|'land',string>>; skins:{name:string;layers:string[]}[] };
  v: 1; id: string; kind: 'image'; name: string; type: string; style: string; notes: string; brief: string; set?: string;
  w: number; h: number; pixel: boolean; palette: string[]; layers: Layer[]; frames: Frame[];
  tags: { name: string; from: number; to: number; loop: boolean }[]; grid: { w: number; h: number } | null; auto?: { x: number; y: number } | null; nine: { l: number; t: number; r: number; b: number } | null; tile: boolean;
}
export type Doc = ModelDoc | ImageDoc;
export type Op = { op: string } & Record<string, unknown>;

export interface ChatMsg { id: string; at: number; role: 'user' | 'agent' | 'info' | 'error'; text: string; meta?: string; images?: string[]; status?: string; step?: string; score?: number; pass?: boolean; rounds?: number; scores?: number[]; left?: string[]; error?: string; judgeError?: string; changed?: boolean; kept?: boolean }
export interface Draft {
  state: 'running' | 'ready'; by: string; note: string; scope: unknown; doc: Doc; steps: { at: number; text: string; n: number }[]; pick: number;
  changes: { added: string[]; removed: string[]; changed: string[]; materials: string[]; params: string[]; clips: string[] };
  variants: { name: string; thumb: string }[];
}
export interface Snapshot { blenderOpen?: boolean;
  id: string; doc: Doc; undo: number; redo: number; undoLabel: string; redoLabel: string; chat: ChatMsg[];
  history: { label: string; by: 'user' | 'agent'; at: number; n: number }[]; draft: Draft | null; created?: string[]; conflicts?: string[];
}
export interface AssetRow { id: string; name: string; kind: 'model' | 'image'; type: string; style: string; updated: number; parts: number; thumb: number; set: string; draft: '' | 'running' | 'ready'; mapStudio?:boolean }
export type FieldType = 'num' | 'int' | 'bool' | 'enum' | 'text' | 'color' | 'vec2' | 'vec3' | 'points2' | 'points3' | 'nums' | 'cells' | 'blob' | 'part' | 'src' | 'ids' | 'edges' | 'edge' | 'expect';
export interface FieldDef { t: FieldType; def?: unknown; min?: number; max?: number; of?: string[]; label?: string; optional?: boolean }
export interface ShapeDef { label: string; help: string; edit?: boolean; fields: Record<string, FieldDef> }
export interface Look { ambient?: number; sun?: number; shade?: string; outline?: number; pixel?: boolean; background?: string }
export interface StyleRow { id: string; kind: 'model' | 'image'; name: string; look: Look | null; pixel: boolean; custom: boolean; palette: string[] }
export interface Catalog {
  types: { id: string; kind: 'model' | 'image'; name: string; hint: string; budget?: number; size?: [number, number] }[];
  styles: StyleRow[]; proven: string[]; schema: { sources: Record<string, ShapeDef>; mods: Record<string, ShapeDef> }; eases: Ease[]; motions: { id: string; name: string; loop: boolean; rigs: string[] }[]; rigs: { id: string; name: string; hint: string }[];
  exports: { model: string[]; image: string[] }; blender: boolean; blenderVersion: string;
}
export interface PartStats { verts?: number; faces?: number; tris: number }
export interface MeshRaw { pos: string; tri: string; poly: string; edges: string; nor: string; col?: string; uv?: string; si?: string; sw?: string }
export interface SyncPart { id: string; key: string; stats: PartStats; broken?: { mod?: string; error: string }; mesh?: MeshRaw | null }
export interface Issue { level: 'error' | 'warn'; code: string; text: string; part?: string }
export interface CheckResult { issues: Issue[]; tris?: number; size?: Vec3; w?: number; h?: number; frames?: number }
export interface ExportResult { token: string; files: { path: string; replaced: boolean; same: boolean }[] }
export interface EngineResult { ok: boolean; text: string }
export interface BatchItem { name: string; type: string; text: string; asset: string; state: 'wait' | 'run' | 'done' | 'fail'; score: number | null; pass: boolean; left: string[]; error: string; engine?: EngineResult | null }
export interface Batch { set: string; kind: 'model' | 'image'; style: string; status: 'running' | 'paused' | 'done'; why?: string; judging?: boolean; items: BatchItem[]; verdict: { score: number; same: boolean; summary: string; odd: { i: number; problem: string }[] } | null }
export type Which = 'doc' | 'draft' | 'base';

export interface GameLimits {side:number;mib:number;tris:number}
export interface GameInfo {dir:string;engine:string;marker?:string;viewport?:number[]}
export interface GameScan {
  kits: KitAsset[];
  ticket:string;root:string;games:GameInfo[];game:GameInfo;profile:GameLimits;folder:string;image:string;model:string;
  inventory:{file:string;w?:number;h?:number;bytes:number;duplicate?:string;invalid?:boolean;source?:string}[];
  typical?:number[];missing:{file:string;source:string}[];checked:number;truncated:boolean;linked:boolean;linkedDir?:string;
  assets:{id:string;name:string;kind:string}[];
}
export interface GameReport {
  receipt:string;format:string;issues:Issue[];over:boolean;large:boolean;canOptimize:boolean;
  files:{name:string;bytes:number;replace:boolean}[];tris?:number;frames?:number;joints?:number;events?:number;
  sheet?:{w:number;h:number;bytes:number;resize?:{w:number;h:number;bytes:number}};
}
export interface GameAudit {
  id:string; issues:Issue[]; tris?:number; sheet?:GameReport['sheet']; over?:boolean; draft?:boolean;
}
export type CliControlCommand = {action:'reset'|'restart'}|{action:'limit';limit:number}|{action:'mode';mode:'auto'|'drawing'};
export interface StudioUsage {limit:number;used:number;busy:boolean;mode:'auto'|'drawing';renewed:boolean;profileId:string;model:string;effort:string;context:{window:number;used:number;at:number}|null;thread:boolean;messages:number}
export interface TabletDevice {serial:string;name:string;state:'device'|'unauthorized'|'offline'}
export interface TabletStatus {id:string;session:string;name:string;online:boolean}
export interface ConceptJob {
  key: string; id: string | null; target: 'chat' | 'set' | 'restyle'; text: string; model: string;
  stage: 'queued' | 'prepare' | 'drawing' | 'receiving' | 'render' | 'ready' | 'planned' | 'error';
  task: 'draw' | 'revise' | 'plan'; created: number; started: number; ended: number;
  position: number; error: string; received: number; chars: number; count: number; selected: number; note?: string;
}
export interface ConceptPick { key: string; index: number }
export interface ConceptImage { title: string; detail: string; image: string }
export interface Creation { kind: 'image' | 'model'; name: string; type: string; style: string; set?: string; w?: number; h?: number }
export interface ArtRequest {
  text: string; brain: import('./Brain').BrainChoice; images?: string[]; scope?: unknown; faces?: unknown;
  variants?: number; auto?: boolean; review?: boolean; mode: 'build' | 'edit'; create?: Creation; initialOps?: Op[];
}
export type ConceptRequest =
  | { target: 'chat'; id: string | null; options: ArtRequest }
  | { target: 'set'; options: { text: string; kind: string; style: string; refs: string[]; brain: unknown } }
  | { target: 'restyle'; options: { ids: string[]; style: string; brain: unknown } };
export type TabletInput = {target:number}&({kind:'undo'|'redo'}|{kind:'stroke';size:number;color:string;erase:boolean;points:[number,number,number][]});
export interface StudioApi {
  mapImage(ticket:string,source:{id:string}|{file:string}):Promise<Uint8Array>;
  mapOpen(ticket:string,id:string):Promise<{name:string; map:import('./lab/mapLayout').StoredMap; revision:string; linked:boolean; atlas:Uint8Array}>;
  mapSave(ticket:string,options:{name:string; map:import('./lab/mapLayout').Layout; skins:Record<string,string>; atlas:Uint8Array; id?:string; revision?:string}): Promise<{id:string;revision:string}>;
  mapPlan(ticket:string,request:{text:string; mode:import('./lab/mapLayout').DesignMode; targetGenre?:import('./lab/mapLayout').Genre; locks?:import('./lab/mapLayout').LockKey[]; map:import('./lab/mapLayout').Layout; brain:import('./Brain').BrainChoice; english:boolean; preview:Uint8Array; samples:string[]; sheet?:Uint8Array}):Promise<string>;
  mapStop(ticket:string):Promise<void>;
  tabletList():Promise<TabletDevice[]>;
  tabletConnect(id:string,serial:string,english:boolean):Promise<TabletStatus>;
  tabletStatus():Promise<TabletStatus|null>;
  tabletStop(session:string):Promise<void>;
  tabletFrame(session:string,frame:{png:Uint8Array;target:number;width:number;height:number;ready:boolean}):Promise<void>;
  tabletAck(session:string,seq:number,ok:boolean):Promise<void>;
  cliControl(id:string,cmd?:CliControlCommand):Promise<StudioUsage>;
  drawingAdvice(id:string,frame:string,question:string,brain:unknown,english:boolean):Promise<string>;
  gamePlayable(ticket:string,id:string,receipt:string):Promise<boolean>;
  gameKit(ticket:string,options:{kit:Kit;name:string;id?:string;revision?:string;starter?:boolean}):Promise<string>;
  gameAudit(ticket:string):Promise<GameAudit[]>;
  gameScan(id:string|null,dir?:string):Promise<GameScan|null>;
  gameSave(ticket:string,settings:GameLimits,id:string|null,link:boolean):Promise<GameLimits>;
  gameCreate(ticket:string,options:{mode:string;file?:string;name:string}):Promise<string>;
  gameTest(ticket:string,id:string,rig:boolean):Promise<GameReport>;
  gameGodot(ticket:string,id:string,receipt:string):Promise<EngineResult|null>;
  gameClose(ticket:string):Promise<void>;
  gameOptimize(ticket:string,id:string,receipt:string):Promise<{tris?:number;sheet?:GameReport['sheet']}>;
  gameExport(ticket:string,id:string,receipt:string,replace:boolean):Promise<ExportResult>;
  saveWebm(bytes:Uint8Array): Promise<boolean>;
  catalog(): Promise<Catalog>;
  list(): Promise<AssetRow[]>;
  create(opts: { kind?: string; name?: string; type?: string; style?: string; w?: number; h?: number; pixel?: boolean; set?: string }): Promise<Snapshot>;
  open(id: string): Promise<Snapshot>;
  close(id: string): Promise<unknown>;
  conceptPreview(key: string, request: (ConceptRequest & {english: boolean}) | null, revision?: {index: number; text: string}): Promise<void>;
  conceptList(): Promise<ConceptJob[]>;
  conceptDetails(key: string): Promise<{items: ConceptImage[]; plan?: import('./Batch').Plan}>;
  conceptRetry(key: string): Promise<void>;
  conceptDrop(key: string): Promise<void>;
  chat(id: string | null, opts: ArtRequest | {pick: ConceptPick}): Promise<Snapshot>;
  stop(id: string): Promise<Snapshot>;
  previewOps(id:string,ops:Op[]):Promise<Snapshot>;
  apply(id: string, ops: Op[], opts?: { label?: string; merge?: string }): Promise<Snapshot>;
  undo(id: string, n?: number): Promise<Snapshot>;
  redo(id: string): Promise<Snapshot>;
  sync(id: string, have: string[], which?: Which): Promise<{ parts: SyncPart[]; ms: number }>;
  check(id: string, which?: Which): Promise<CheckResult>;
  previewLod(id: string): Promise<{ tris:number; png:string }[]>;
  blenderCopy(id: string, action: 'open' | 'receive' | 'cancel'): Promise<boolean>;
  freeze(id: string, part: string): Promise<Snapshot>;
  preparePaint(id: string, part: string, opts: { size: number; ao: number }): Promise<Snapshot>;
  describeStyle(blobs: string[], brain: { kind: string; profileId: string; model: string; effort: string }, kind: string): Promise<{ name: string; guide: string; pixel: boolean; look: Look }>;
  duplicate(id: string, name?: string): Promise<Snapshot>;
  batch(): Promise<Batch | null>;
  batchPlan(o: {pick: ConceptPick}): Promise<void>;
  batchStart(o: unknown): Promise<Batch>;
  batchRestyle(o: {pick: ConceptPick}): Promise<Batch>;
  batchStop(): Promise<Batch | null>;
  batchResume(): Promise<Batch>;
  batchRetry(i: number): Promise<Batch>;
  batchClear(): Promise<null>;
  engineCheck(id: string): Promise<EngineResult | null>;
  image3d(): Promise<Image3DState>;
  image3dPreview(o: { blob?: string; asset?: string; which?: Which; frame?: string; clean: boolean }): Promise<{blob:string; preview:string}>;
  image3dRun(o: { blob: string; name: string; type: string; style: string; size: number; faces: number; clean: boolean }): Promise<{ id: string; pose: { iou: number; colored: boolean }; total: number; vram?: number }>;
  image3dStop(): Promise<Image3DState>;
  image3dChoose(): Promise<Image3DState>;
  remove(id: string): Promise<{ token: string; id: string }>;
  restore(token: { token: string; id: string }): Promise<unknown>;
  thumb(id: string): Promise<Uint8Array | null>;
  blob(id: string): Promise<Uint8Array | null>;
  putImage(bytes: Uint8Array): Promise<{ blob: string; w: number; h: number }>;
  importImage(bytes: Uint8Array, name: string, opts?: { type?: string; style?: string; pixel?: boolean; set?: string }): Promise<Snapshot>;
  importFiles(): Promise<{ opened: string[]; errors: string[] }>;
  exportFile(id: string, format: string): Promise<{ canceled?: boolean; files?: string[] }>;
  exportProject(id: string, format: string, folder?: string): Promise<ExportResult>;
  undoExport(token: string): Promise<unknown>;
  reveal(rel: string): Promise<unknown>;
  chooseBlender(): Promise<Catalog>;
  keep(id: string, only?: string[]): Promise<Snapshot>;
  discard(id: string): Promise<Snapshot>;
  pick(id: string, i: number): Promise<Snapshot>;
  clearChat(id: string): Promise<Snapshot>;
  saveStyle(style: unknown): Promise<Catalog & { id: string }>;
  removeStyle(id: string): Promise<Catalog>;
  palette(blobs: string[], n?: number): Promise<string[]>;
  onEvent(cb: (ev: { type: string; payload: unknown }) => void): () => void;
}
/** Ảnh thành 3D (TripoSG trên máy): đã cài chưa và việc đang chạy. */
export interface Image3DState { ready: boolean; job: { step: string; at: number; of: number; started: number } | null }
export const api = (): StudioApi => (window as unknown as { studio: { asset: StudioApi } }).studio.asset;
/** Lỗi qua IPC có tiền tố của Electron; chỉ hiện phần người dùng cần đọc. */
export const errText = (e: unknown) => diagnostic(String((e as Error)?.message || e).replace(/^Error invoking remote method '[^']+': (?:\w*Error: )?/, ''));
