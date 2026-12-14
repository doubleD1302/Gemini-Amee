import { createContext, type ReactNode } from 'react';
import type { Brain } from './Brain';
export const ProjectControls = createContext<{ folders: ReactNode; tools: ReactNode } | null>(null);
/** AI đang chọn, dùng chung cho trang thư viện và khung chat. */
export const BrainContext = createContext<Brain | null>(null);
