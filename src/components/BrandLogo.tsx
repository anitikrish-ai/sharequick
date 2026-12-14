import React, { useState } from 'react';

interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<BrandLogoProps['size']>, string> = {
  xs: 'w-5 h-5',
  sm: 'w-7 h-7',
  md: 'w-9 h-9',
  lg: 'w-12 h-12',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'sm', className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <span
        aria-hidden="true"
        className={`${SIZE_CLASSES[size]} ${className} rounded-[22%] bg-[#01103B] border border-white/15 flex items-center justify-center shrink-0 shadow-sm`}
      >
        <svg viewBox="0 0 24 24" className="w-[62%] h-[62%] text-[#60A5FA]" fill="none" stroke="currentColor" strokeWidth="2.1">
          <circle cx="12" cy="12" r="8" strokeDasharray="4 2.5" />
          <circle cx="12" cy="10" r="2.6" fill="currentColor" stroke="none" />
        </svg>
      </span>
    );
  }

  return (
    <img
      src="/assets/aistudio/Untitled-256_3b120be7.png"
      alt="QuickSave logo"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${SIZE_CLASSES[size]} ${className} rounded-[22%] object-contain shrink-0 select-none drop-shadow-[0_2px_6px_rgba(1,16,59,0.22)]`}
    />
  );
};
