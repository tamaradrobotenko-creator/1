import React, { useEffect, useState } from 'react';
import { Gem } from 'lucide-react';

interface CatalogImageProps {
  src: string;
  alt: string;
  className?: string;
  compact?: boolean;
}

export const CatalogImage: React.FC<CatalogImageProps> = ({
  src,
  alt,
  className = '',
  compact = false,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#EFEAE0] dark:bg-[#141318] text-[#6B6572] dark:text-[#B5AEB8] ${
          compact ? 'p-1' : 'p-4'
        } text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <Gem
          className={`${
            compact ? 'w-5 h-5' : 'w-7 h-7 mb-2'
          } stroke-[1.25] text-[#9A7426] dark:text-[#E5C57B] opacity-85`}
        />
        {!compact && (
          <span className="font-serif text-xs text-[#18161B] dark:text-[#F6F1E9] line-clamp-2">
            {alt}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
