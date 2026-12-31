const colors = ["#34d399", "#56b6ff", "#f87171", "#bd96ff", "#ffb342"];
export default function TeamIcon({
  index,
  size = 28,
}: {
  index: number;
  size?: number;
}) {
  const fill = colors[index];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      style={{ width: size, height: size }}
    >
      <path
        fill={fill}
        opacity=".16"
        d="M16 0a16 16 0 1 0 0 32 16 16 0 1 0 0-32"
      />
      <g fill={fill}>
        <path
          d={
            [
              "M5 13 16 6l11 7v11l-11 4-11-4Z",
              "M5 20a11 11 0 0 1 22 0v5H5Z",
              "M5 7l6 5h10l6-5v18H5Z",
              "M4 17 16 5l12 12-4 8H8Z",
              "M6 10h20v15H6z",
            ][index]
          }
        />
        <rect x="5" y="13" width="22" height="13" rx="5" />
        <path stroke={fill} strokeWidth="2" d="M16 7v6" />
        <circle cx="16" cy="6" r="2" />
      </g>
      <rect x="8" y="14" width="16" height="9" rx="4" fill="#191a20" />
      <path
        d="M13 17v3m6-3v3"
        stroke="white"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
