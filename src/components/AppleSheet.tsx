import React, { useEffect } from 'react';
import { motion } from 'motion/react';

interface AppleSheetProps {
  labelledBy: string;
  maxWidthClass?: string;
  zIndexClass?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const AppleSheet: React.FC<AppleSheetProps> = ({
  labelledBy,
  maxWidthClass = 'max-w-xl',
  zIndexClass = 'z-50',
  onClose,
  children,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center sm:p-4`}
    >
      {/* Lightweight dimmed backdrop */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.14, ease: 'easeOut' }}
        onClick={onClose}
        className="absolute inset-0 bg-black/42 dark:bg-black/68"
      />

      {/* Native iOS Sheet container */}
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 14, scale: 0.99 }}
        transition={{ type: 'spring', stiffness: 460, damping: 38, mass: 0.78 }}
        className={`relative w-full ${maxWidthClass} qs-glass-chrome will-change-[transform,opacity] rounded-t-[28px] sm:rounded-[24px] border border-black/[0.08] dark:border-white/[0.12] shadow-[0_20px_50px_-15px_rgba(0,0,0,0.28)] overflow-hidden flex flex-col max-h-[90vh]`}
      >
        {/* Native iOS sheet grabber on mobile */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0" aria-hidden="true">
          <span className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/25" />
        </div>
        {children}
      </motion.div>
    </div>
  );
};
