// Zero-dependency 16x16 linear SVG icon components for the workbench UI.
import type { ReactNode } from "react";

export interface IconProps {
  size?: number;
  className?: string;
}

function Svg({
  size = 16,
  className,
  children,
}: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className ? `icon ${className}` : "icon"}
    >
      {children}
    </svg>
  );
}

export function TerminalIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="1.75" y="2.5" width="12.5" height="11" rx="2" />
      <path d="M4.5 6.25 6.75 8 4.5 9.75" />
      <path d="M8.5 10h3" />
    </Svg>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h3l1.3 1.5h5.2A1.25 1.25 0 0 1 14 5.75v6A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75z" />
    </Svg>
  );
}

export function GlobeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M2.5 8h11" />
      <path d="M8 2.25c1.8 1.6 2.5 3.6 2.5 5.75S9.8 12.15 8 13.75C6.2 12.15 5.5 10.15 5.5 8S6.2 3.85 8 2.25Z" />
    </Svg>
  );
}

export function HardDriveIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 9.25 4.1 4A1.25 1.25 0 0 1 5.3 3h5.4a1.25 1.25 0 0 1 1.2.9L13.5 9.25" />
      <rect x="2" y="9" width="12" height="4" rx="1.25" />
      <path d="M10.75 11h.5" />
    </Svg>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="2.25" />
      <path d="M8 1.75v1.4M8 12.85v1.4M1.75 8h1.4M12.85 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
    </Svg>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
      <circle cx="5.5" cy="4.5" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="10.5" cy="8" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="6.5" cy="11.5" r="1.25" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function CpuIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1" />
      <path d="M6.25 2v2.25M9.75 2v2.25M6.25 11.75V14M9.75 11.75V14M2 6.25h2.25M2 9.75h2.25M11.75 6.25H14M11.75 9.75H14" />
    </Svg>
  );
}

export function InfoIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 7.5v3.5" />
      <path d="M8 5.25h.01" />
    </Svg>
  );
}

export function PlayIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4.5 3.25 12.25 8 4.5 12.75z" />
    </Svg>
  );
}

export function SquareIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.25" />
    </Svg>
  );
}

export function RotateCcwIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 4.25v3h3" />
      <path d="M3.4 7.25A5 5 0 1 1 4.25 11.4" />
    </Svg>
  );
}

export function PowerIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 2.25v5" />
      <path d="M4.6 4.4a5.25 5.25 0 1 0 6.8 0" />
    </Svg>
  );
}

export function ZapIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8.75 1.75 3.5 9h4.25l-.5 5.25L12.5 7H8.25z" />
    </Svg>
  );
}

export function RefreshCwIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M13.25 3.5v3h-3" />
      <path d="M2.75 12.5v-3h3" />
      <path d="M12.9 6.5A5 5 0 0 0 4.35 4.65L2.75 6.25" />
      <path d="M3.1 9.5a5 5 0 0 0 8.55 1.85l1.6-1.6" />
    </Svg>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 3.25v9.5M3.25 8h9.5" />
    </Svg>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="5.5" y="5.5" width="7.75" height="7.75" rx="1.25" />
      <path d="M10.5 5.5V4a1.25 1.25 0 0 0-1.25-1.25H4A1.25 1.25 0 0 0 2.75 4v5.25A1.25 1.25 0 0 0 4 10.5h1.5" />
    </Svg>
  );
}

export function ClipboardIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3.25" y="3.5" width="9.5" height="10.25" rx="1.25" />
      <path d="M6 3.5v-.75a.75.75 0 0 1 .75-.75h2.5a.75.75 0 0 1 .75.75v.75" />
      <path d="M5.75 7.5h4.5M5.75 10h3.5" />
    </Svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.25 10.25 3.25 3.25" />
    </Svg>
  );
}

export function FileTextIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 2.25h5.75L12.5 5.5v8.25H3.5z" />
      <path d="M9 2.25V5.5h3.5" />
      <path d="M5.75 8.25h4.5M5.75 10.75h3" />
    </Svg>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6.5 9.5 9.5 6.5" />
      <path d="M5.5 11.75a3 3 0 0 1-1.25-5.73l1.45-1.45a3 3 0 0 1 4.25 4.24" />
      <path d="M10.5 4.25a3 3 0 0 1 1.25 5.73l-1.45 1.45a3 3 0 0 1-4.25-4.24" />
    </Svg>
  );
}

export function ArrowUpIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 12.75V3.5" />
      <path d="M4.25 7.25 8 3.5l3.75 3.75" />
    </Svg>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 3.25v9.25" />
      <path d="M4.25 8.75 8 12.5l3.75-3.75" />
    </Svg>
  );
}

export function FolderPlusIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2 4.25A1.25 1.25 0 0 1 3.25 3h3l1.3 1.5h5.2A1.25 1.25 0 0 1 14 5.75v6A1.25 1.25 0 0 1 12.75 13h-9.5A1.25 1.25 0 0 1 2 11.75z" />
      <path d="M8 7v3.5M6.25 8.75h3.5" />
    </Svg>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 10V3.25" />
      <path d="M5 6.25 8 3.25l3 3" />
      <path d="M2.75 11v1.5a1 1 0 0 0 1 1h8.5a1 1 0 0 0 1-1V11" />
    </Svg>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M8 2.75V9.5" />
      <path d="M5 6.75 8 9.75l3-3" />
      <path d="M2.75 11v1.5a1 1 0 0 0 1 1h8.5a1 1 0 0 0 1-1V11" />
    </Svg>
  );
}

export function PencilIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m10.75 2.75 2.5 2.5-7.5 7.5H3.25v-2.5z" />
      <path d="m9.25 4.25 2.5 2.5" />
    </Svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.75 4.5h10.5" />
      <path d="M6 4.5V3a.75.75 0 0 1 .75-.75h2.5A.75.75 0 0 1 10 3v1.5" />
      <path d="M4.25 4.5 4.9 12.6a1 1 0 0 0 1 .9h4.2a1 1 0 0 0 1-.9l.65-8.1" />
    </Svg>
  );
}

export function EyeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M1.75 8s2.25-3.75 6.25-3.75S14.25 8 14.25 8 12 11.75 8 11.75 1.75 8 1.75 8Z" />
      <circle cx="8" cy="8" r="1.75" />
    </Svg>
  );
}

export function EyeOffIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.25 2.25 13.75 13.75" />
      <path d="M6.65 4.4A6.7 6.7 0 0 1 8 4.25c4 0 6.25 3.75 6.25 3.75a10.6 10.6 0 0 1-2.1 2.45" />
      <path d="M4.45 5.95A10.7 10.7 0 0 0 1.75 8S4 11.75 8 11.75c.85 0 1.6-.17 2.28-.45" />
    </Svg>
  );
}

export function MaximizeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M9.75 2.5h3.75v3.75M6.25 13.5H2.5V9.75M13.5 2.5 9.25 6.75M2.5 13.5l4.25-4.25" />
    </Svg>
  );
}

export function MinimizeIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M13.5 6.25H9.75V2.5M2.5 9.75h3.75v3.75M9.75 6.25 13.5 2.5M6.25 9.75 2.5 13.5" />
    </Svg>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m4 6 4 4 4-4" />
    </Svg>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m6 4 4 4-4 4" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m3.25 8.5 3 3 6.5-6.5" />
    </Svg>
  );
}

export function AlertTriangleIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M7.15 3.1a1 1 0 0 1 1.7 0l4.9 8.5a1 1 0 0 1-.86 1.5H3.11a1 1 0 0 1-.86-1.5z" />
      <path d="M8 6.25v3" />
      <path d="M8 11.25h.01" />
    </Svg>
  );
}

export function LanguagesIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 4.25h6M5.5 2.75v1.5M4 4.25c.3 2.1 1.4 3.9 3.1 5" />
      <path d="M7.5 4.25c-.4 2-1.6 3.8-3.6 5" />
      <path d="M8.75 13.25 11.15 7l2.4 6.25M9.5 11.25h3.3" />
    </Svg>
  );
}
