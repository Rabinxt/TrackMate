/** Route content enters with the shared panel spring (Phase 11). Never delays input: no exit wait. */
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { useMotionPresets } from '@/lib/motion';

/**
 * Which part of the URL counts as "a new page": the app section, or one tracker or draft. Tabs
 * and drawers inside a tracker keep their page (and state).
 */
export function sectionKey(pathname: string): string {
  const s = pathname.split('/');
  return s.slice(0, s[2] === 'trackers' || s[2] === 'new' ? 4 : 3).join('/');
}

export function PageTransition({ k, children }: { k: string; children: ReactNode }) {
  const { reduce, panel } = useMotionPresets();
  return (
    <motion.div
      key={k}
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={panel}
    >
      {children}
    </motion.div>
  );
}
