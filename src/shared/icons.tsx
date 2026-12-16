import type { JSX } from "react";

interface IconProps {
  size?: number;
}

/** 线条风格的图标，统一使用 `currentColor`，随文字颜色变化。 */
function createIcon(paths: JSX.Element) {
  return function Icon({ size = 16 }: IconProps): JSX.Element {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {paths}
      </svg>
    );
  };
}

export const FileIcon = createIcon(
  <>
    <path d="M5.5 1.75h5.65a2 2 0 0 1 1.42.59l3.34 3.34a2 2 0 0 1 .59 1.41v9.16a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V3.75a2 2 0 0 1 2-2Z" />
    <path d="M11.5 2v3.5A1.5 1.5 0 0 0 13 7h3.25" fill="currentColor" fillOpacity=".14" />
    <path d="M7 10.5h6M7 14h4" />
  </>,
);

export const FolderIcon = createIcon(
  <path d="M1.75 5a2 2 0 0 1 2-2h3.1c1.5 0 1.9 2 3.4 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3.75a2 2 0 0 1-2-2Z" />
);

export const FolderOpenIcon = createIcon(
  <>
    <path d="M2 15V5a2 2 0 0 1 2-2h3c1.5 0 2 2 3.5 2H15a2 2 0 0 1 2 2v1" />
    <path
      d="M2.1 14.5 3.6 9.6A2.25 2.25 0 0 1 5.75 8h11.5a1.5 1.5 0 0 1 1.44 1.94l-1.66 5.47A2.25 2.25 0 0 1 14.88 17H4a2 2 0 0 1-1.9-2.5Z"
      fill="currentColor"
      fillOpacity=".12"
    />
  </>,
);

export const SaveIcon = createIcon(
  <>
    <path d="M4.5 2.5h8a2 2 0 0 1 1.41.59l3 3a2 2 0 0 1 .59 1.41v8a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2Z" />
    <path d="M6.5 2.5V6a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V2.5" fill="currentColor" fillOpacity=".14" />
    <path d="M6 17.5v-5a1.5 1.5 0 0 1 1.5-1.5h5a1.5 1.5 0 0 1 1.5 1.5v5" />
  </>,
);

export const EyeIcon = createIcon(
  <>
    <path d="M1.25 10S4.25 4 10 4s8.75 6 8.75 6-3 6-8.75 6-8.75-6-8.75-6Z" />
    <circle cx="10" cy="10" r="2.6" fill="currentColor" fillOpacity=".16" />
  </>,
);

export const PencilIcon = createIcon(
  <>
    <path d="m2.25 17.75 1-4.4L13.7 2.9a2.4 2.4 0 0 1 3.4 3.4L6.65 16.75Z" />
    <path d="m11.9 4.7 3.4 3.4M11 17.5h6.5" />
  </>,
);

export const OutlineIcon = createIcon(
  <>
    <rect x="1.75" y="2.75" width="16.5" height="14.5" rx="2.25" />
    <path d="M12 3v14h4a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Z" fill="currentColor" fillOpacity=".16" stroke="none" />
    <path d="M12 3v14M5 7.75h3.75M5 11.5h2.5" />
  </>,
);

export const SunIcon = createIcon(
  <>
    <circle cx="10" cy="10" r="3.75" fill="currentColor" fillOpacity=".12" />
    <path d="M10 1.25v1.9M10 16.85v1.9M1.25 10h1.9M16.85 10h1.9M3.8 3.8l1.35 1.35m9.7 9.7 1.35 1.35M3.8 16.2l1.35-1.35m9.7-9.7 1.35-1.35" />
  </>,
);

export const MoonIcon = createIcon(
  <path d="M17.7 11.8A7.9 7.9 0 0 1 8.2 2.3a7.9 7.9 0 1 0 9.5 9.5Z" fill="currentColor" fillOpacity=".12" />
);

export const MonitorIcon = createIcon(
  <>
    <rect x="1.75" y="2.5" width="16.5" height="11.75" rx="2.25" />
    <path d="M6.5 17.5h7M10 14.5v3" />
  </>,
);

export const UpdateIcon = createIcon(
  <>
    <circle cx="10" cy="10" r="8" />
    <path d="M10 13.75v-7.5M6.75 9.5 10 6.25l3.25 3.25" />
  </>,
);

export const CloseIcon = createIcon(<path d="M5 5l10 10M15 5 5 15" />);

export const ReloadIcon = createIcon(
  <path d="M17 10a7 7 0 1 1-2-5l1.5 1.5M16.5 2.5v4h-4" />,
);

export const SidebarIcon = createIcon(
  <>
    <rect x="1.75" y="2.75" width="16.5" height="14.5" rx="2.25" />
    <path d="M8 3v14" />
  </>,
);

export const ChevronIcon = createIcon(<path d="m7.5 5 5 5-5 5" />);
