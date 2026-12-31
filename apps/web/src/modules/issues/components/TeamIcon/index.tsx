const variants = new Map<string, number>([
  ["flowagent", 0],
  ["backend", 1],
  ["android", 2],
  ["review", 3],
  ["verification", 4],
  ["research", 5],
  ["frontend", 6],
  ["release", 7],
  ["ios", 8],
]);
const colors = ["#34d399", "#56b6ff", "#f87171", "#bd96ff", "#ffb342"];
export default function TeamIcon({
  index,
  name,
  size = 28,
}: {
  index: number;
  name?: string;
  size?: number;
}) {
  const fill = colors[index];
  const kind = name?.split(" ")[0].toLowerCase();
  const variant = variants.get(kind || "") ?? index;
  const shape = [
    "M8 9a8 8 0 0 1 16 0 8 8 0 0 1 0 15 6 6 0 0 1-8 5 6 6 0 0 1-8-5A8 8 0 0 1 8 9",
    "M2 6 16 1 30 6V26L16 31 2 26Z",
    "M11 5Q16-2 21 5L31 24Q32 30 16 30T1 24Z",
    "M1 16a15 15 0 1 1 30 0 15 15 0 0 1-30 0",
    "M2 6 16 1 30 6V26L16 31 2 26Z",
    "M11 5Q16-2 21 5L31 24Q32 30 16 30T1 24Z",
    "M2 6 16 1 30 6V26L16 31 2 26Z",
    "M8 9a8 8 0 0 1 16 0 8 8 0 0 1 0 15 6 6 0 0 1-8 5 6 6 0 0 1-8-5A8 8 0 0 1 8 9",
    "M16 1Q44 30 16 30T16 1",
  ][variant];
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      style={{ width: size, height: size }}
    >
      <g className="studio-bot">
        <path
          d={shape}
          fill={
            [
              "#21bd88",
              "#51bafa",
              "#ff696e",
              "#9ad755",
              "#ffbd21",
              "#f552a4",
              "#ffce17",
              "#0ed1c5",
              "#a974ff",
            ][variant]
          }
        />
        <path
          d="M12 14v6m8-6v6"
          stroke="white"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </g>
      <g className="standard-bot">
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
      </g>
    </svg>
  );
}
