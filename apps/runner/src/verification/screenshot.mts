// Capture one inline PNG per check. Commands cannot ask the runner to read arbitrary files.
export function extractScreenshot(stdout: string) {
  const prefix = "WORKHUB_SCREENSHOT=";
  let image: string | undefined;
  const text = stdout
    .split("\n")
    .filter((line) => {
      if (!line.startsWith(prefix)) return true;
      const value = line.slice(prefix.length).trim();
      if (!image && /^iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/.test(value)) {
        const png = Buffer.from(value, "base64");
        if (
          png.length >= 57 &&
          png.toString("ascii", 12, 16) === "IHDR" &&
          png.readUInt32BE(16) * png.readUInt32BE(20) > 0 &&
          png.readUInt32BE(16) * png.readUInt32BE(20) <= 40000000 &&
          png.subarray(-12).toString("hex") === "0000000049454e44ae426082"
        )
          image = value;
      }
      return false;
    })
    .join("\n");
  return { image, text };
}
