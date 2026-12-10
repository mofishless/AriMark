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
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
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
    <path d="M4 1.75h5l3.25 3.25v9.25H4z" />
    <path d="M9 1.75V5h3.25" />
  </>,
);

export const FolderIcon = createIcon(
  <path d="M1.75 4.25a1 1 0 0 1 1-1h3.25L7.5 5.25h5.75a1 1 0 0 1 1 1v5.5a1 1 0 0 1-1 1h-10.5a1 1 0 0 1-1-1z" />,
);

export const FolderOpenIcon = createIcon(
  <>
    <path d="M1.75 3.75a1 1 0 0 1 1-1h3l1.5 2h5.25a1 1 0 0 1 1 1v1" />
    <path d="M3.25 13.25h9.75l1.25-6.25H3.75z" />
  </>,
);

export const SaveIcon = createIcon(
  <>
    <path d="M2.75 2.25h8.75l2.25 2.25v9.25H2.75z" />
    <path d="M5.25 2.25v3.5h5v-3.5" />
    <path d="M5.25 13.75v-4h5.5v4" />
  </>,
);

export const EyeIcon = createIcon(
  <>
    <path d="M1.25 8s2.5-4.5 6.75-4.5S14.75 8 14.75 8s-2.5 4.5-6.75 4.5S1.25 8 1.25 8z" />
    <circle cx="8" cy="8" r="2" />
  </>,
);

export const PencilIcon = createIcon(
  <path d="M10.75 2.25l3 3-8.5 8.5-3.75.75.75-3.75zM9.25 3.75l3 3" />,
);

export const ListIcon = createIcon(
  <path d="M3 3.5h3.5M3 8h3.5M3 12.5h3.5M9.5 3.5H13M9.5 8H13M9.5 12.5H13" />,
);

export const SunIcon = createIcon(
  <>
    <circle cx="8" cy="8" r="3" />
    <path d="M8 1.25v1.5M8 13.25v1.5M1.25 8h1.5M13.25 8h1.5M3.25 3.25l1 1M11.75 11.75l1 1M12.75 3.25l-1 1M4.25 11.75l-1 1" />
  </>,
);

export const MoonIcon = createIcon(
  <path d="M13.5 9.5a6 6 0 0 1-7-7 6 6 0 1 0 7 7z" />,
);

export const MonitorIcon = createIcon(
  <>
    <rect x="1.75" y="2.25" width="12.5" height="8.5" rx="1" />
    <path d="M5.75 14h4.5M8 10.75V14" />
  </>,
);

export const CloseIcon = createIcon(<path d="M4 4l8 8M12 4l-8 8" />);

export const ReloadIcon = createIcon(
  <>
    <path d="M13.25 8a5.25 5.25 0 1 1-1.5-3.7" />
    <path d="M13.5 1.75v3h-3" />
  </>,
);

export const SidebarIcon = createIcon(
  <>
    <rect x="1.75" y="2.5" width="12.5" height="11" rx="1.5" />
    <path d="M6.25 2.5v11" />
  </>,
);

export const ChevronIcon = createIcon(<path d="M6 4l4 4-4 4" />);

export const UpdateIcon = createIcon(
  <>
    <path d="M8 2.5v7.5" />
    <path d="M4.75 7l3.25 3.25L11.25 7" />
    <path d="M2.75 11v2.25h10.5V11" />
  </>,
);
