import { BookMarked } from "lucide-react";
import { useState } from "react";
export default function ProjectIcon({ src }: { src?: string }) {
  const [failed, setFailed] = useState("");
  if (
    !src ||
    failed === src ||
    !/^(https:\/\/|data:image\/png;base64,)/i.test(src)
  )
    return <BookMarked className="text-muted" />;
  return (
    <img
      className="size-4 shrink-0 rounded object-cover"
      src={src}
      loading="lazy"
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(src)}
    />
  );
}
