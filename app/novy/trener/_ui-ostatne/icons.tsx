import type { SVGProps } from "react";

/* Doplnkové ikony (rovnaký štýl ako app/novy/ui/Icon: 24 px, čiara 1.5). V zdieľanej sade ich nie je. */
const base = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

type P = { size?: number } & Omit<SVGProps<SVGSVGElement>, "name">;

export const PencilIcon = ({ size = 18, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17z" />
    <path d="m14.5 7.5 3 3" />
  </svg>
);
export const TrashIcon = ({ size = 18, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
  </svg>
);
export const ScanIcon = ({ size = 18, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 8v8M12 8v8M16 8v8" />
  </svg>
);
export const DownloadIcon = ({ size = 18, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <path d="M12 4v11M7 11l5 5 5-5M5 20h14" />
  </svg>
);
export const ExternalIcon = ({ size = 18, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </svg>
);
export const ImageIcon = ({ size = 24, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4 17 5-5 4 4 3-3 4 4" />
  </svg>
);
export const ArrowUpIcon = ({ size = 18, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);
export const ClockIcon = ({ size = 16, ...r }: P) => (
  <svg {...base} width={size} height={size} {...r}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
