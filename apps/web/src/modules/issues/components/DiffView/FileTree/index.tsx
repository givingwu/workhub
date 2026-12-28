import { type FileDiffMetadata } from "@pierre/diffs";
import { Check, ChevronRight, FileCode2, Folder } from "lucide-react";

export type Item = {
  file: FileDiffMetadata;
  plus: number;
  minus: number;
  index: number;
};
type Tree = { dirs: Map<string, Tree>; files: Item[] };
const tree = (): Tree => ({ dirs: new Map(), files: [] });
export function build(items: Item[]) {
  const root = tree();
  for (const item of items) {
    let node = root;
    for (const name of item.file.name.split("/").slice(0, -1)) {
      if (!node.dirs.has(name)) node.dirs.set(name, tree());
      node = node.dirs.get(name)!;
    }
    node.files.push(item);
  }
  return root;
}
export function Stats({ plus, minus }: { plus: number; minus: number }) {
  return (
    <span className="inline-flex gap-1.5 font-mono text-xs font-medium shrink-0">
      <span className="text-good">+{plus}</span>
      <span className="text-bad">−{minus}</span>
    </span>
  );
}
type TreeProps = {
  node: Tree;
  select: (i: number) => void;
  viewed: number[];
  active: number;
};
export function Files({ node, ...props }: TreeProps) {
  return (
    <>
      {[...node.dirs].map(([dir, child]) => (
        <details
          key={dir}
          open
          className="[&[open]>summary>svg:first-child]:rotate-90"
        >
          <summary className="flex gap-1.5 items-center py-1.5 rounded-md hover:bg-tone text-[13px] [&>svg:first-child]:transition-transform">
            <ChevronRight className="size-3.5! text-muted" />
            <Folder className="fill-blue-400 text-blue-400" />
            {dir}
          </summary>
          <div className="ml-2 border-l pl-1.5">
            <Files {...props} node={child} />
          </div>
        </details>
      ))}
      {node.files.map((item) => (
        <button
          key={item.index}
          type="button"
          title={item.file.name}
          aria-current={props.active === item.index}
          onClick={() => props.select(item.index)}
          className="row w-full rounded-md text-[13px] text-left py-1.5 px-1 hover:bg-tone aria-current:bg-blue-500/10 aria-current:text-info"
        >
          {props.viewed.includes(item.index) ? (
            <Check className="text-good" />
          ) : (
            <FileCode2 className="text-muted" />
          )}
          <span className="grow truncate">
            {item.file.name.split("/").at(-1)}
          </span>
          <Stats {...item} />
        </button>
      ))}
    </>
  );
}
