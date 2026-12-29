interface BrandLogoProps {
  size?: number;
}

export function BrandLogo({ size = 24 }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#111821" stroke="#223042" strokeWidth="1.5" />
      <path
        d="M9.5 16C9.5 12.4101 12.4101 9.5 16 9.5C18.2345 9.5 20.2059 10.6277 21.375 12.3438"
        stroke="#22C55E"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M22.5 16C22.5 19.5899 19.5899 22.5 16 22.5C13.7655 22.5 11.7941 21.3723 10.625 19.6562"
        stroke="#38BDF8"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="16" cy="16" r="2.75" fill="#22C55E" />
    </svg>
  );
}
