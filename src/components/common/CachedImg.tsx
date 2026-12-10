// src/components/common/CachedImg.tsx
import React from 'react';
import { useCachedImage } from '../../lib/cacheUtils';

export interface CachedImgProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  updatedAt?: string | number | null;
  cacheKey?: string;
}

export const CachedImg: React.FC<CachedImgProps> = ({
  src,
  updatedAt,
  cacheKey,
  alt = '',
  loading = 'lazy',
  decoding = 'async',
  ...rest
}) => {
  const cachedSrc = useCachedImage(src, updatedAt, cacheKey);
  if (!cachedSrc) return null;

  return (
    <img
      src={cachedSrc}
      alt={alt}
      loading={loading}
      decoding={decoding}
      {...rest}
    />
  );
};
