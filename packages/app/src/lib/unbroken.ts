import type { ReactNode } from 'react';
import { unbroken } from '@openrun/text';

// For a component that shows a text or anything else
export const unbrokenNode = (node: ReactNode): ReactNode =>
  typeof node === 'string' ? unbroken(node) : node;
