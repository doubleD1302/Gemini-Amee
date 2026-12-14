import { createContext } from 'react';
import type { Brain } from './Brain';
/** AI đang chọn, dùng chung cho trang thư viện và khung chat. */
export const BrainContext = createContext<Brain | null>(null);
