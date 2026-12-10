interface BrandLogoProps {
  size?: number;
  className?: string;
  alt?: string;
}

export default function BrandLogo({ size = 32, className, alt = '' }: BrandLogoProps) {
  return <img src="/logo.png" alt={alt} width={size} height={size} className={className} decoding="async" />;
}
