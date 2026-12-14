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
      {/* Dimmed frosted backdrop */}
      <motion.div
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        onClick={onClose}
        className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-md"
      />

      {/* Native iOS Sheet container */}
      <motion.div
        initial={{ opacity: 0, y: 28, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.985 }}
        transition={{ type: 'spring', stiffness: 410, damping: 36, mass: 0.88 }}
        className={`relative w-full ${maxWidthClass} rounded-t-[28px] sm:rounded-[24px] border border-black/[0.08] dark:border-white/[0.12] bg-[#FFFFFF]/92 dark:bg-[#1C1C1E]/92 backdrop-blur-2xl shadow-[0_24px_60px_-15px_rgba(0,0,0,0.28)] overflow-hidden flex flex-col max-h-[90vh]`}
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
