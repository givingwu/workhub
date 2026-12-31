export type Example = [unknown[], unknown];
export type Task = {
  id: string;
  level: 1 | 2 | 3 | 4;
  spec: string;
  source: string;
  visible: Example[];
  hidden: Example[];
};
export const bank: Task[] = [
  {
    id: "duration",
    level: 1,
    spec: "Format a nonnegative integer number of seconds as H:MM:SS. Hours never wrap and have no padding. Minutes and seconds always have two digits.",
    source:
      "export function solve(s){return new Date(s*1000).toISOString().slice(11,19)}",
    visible: [
      [[61], "0:01:01"],
      [[3600], "1:00:00"],
    ],
    hidden: [
      [[0], "0:00:00"],
      [[90061], "25:01:01"],
      [[360059], "100:00:59"],
    ],
  },
  {
    id: "suffix",
    level: 1,
    spec: "Replace the last extension of a POSIX file path with the given extension (without dot). Dot at the first character of the basename is not an extension. If absent append it. A trailing dot is an empty extension. Keep directory text exactly.",
    source:
      'export function solve(path,ext){return path.split(".")[0]+"."+ext}',
    visible: [
      [["dir/a.tar.gz", "js"], "dir/a.tar.js"],
      [["a", "txt"], "a.txt"],
    ],
    hidden: [
      [["a.b/.env", "local"], "a.b/.env.local"],
      [[".a.b", "c"], ".a.c"],
      [["/a//b.", "c"], "/a//b.c"],
    ],
  },
  {
    id: "slots",
    level: 2,
    spec: "Given unsorted busy intervals [start,end) and a window [lo,hi), return maximal free intervals inside the window in ascending order. Ignore empty/reversed ranges, clip to the window, coalesce overlaps and touching intervals. Empty/reversed windows return [].",
    source:
      "export function solve(busy,lo,hi){let r=[];for(const [a,b] of busy){if(lo<a)r.push([lo,a]);lo=b}if(lo<hi)r.push([lo,hi]);return r}",
    visible: [
      [
        [
          [
            [5, 7],
            [1, 3],
          ],
          0,
          8,
        ],
        [
          [0, 1],
          [3, 5],
          [7, 8],
        ],
      ],
      [[[], 0, 2], [[0, 2]]],
    ],
    hidden: [
      [
        [
          [
            [-2, 3],
            [1, 2],
            [3, 5],
            [8, 15],
          ],
          0,
          10,
        ],
        [[5, 8]],
      ],
      [
        [
          [
            [1, 1],
            [7, 3],
            [12, 13],
          ],
          0,
          9,
        ],
        [[0, 9]],
      ],
      [[[[0, 8]], 3, 3], []],
    ],
  },
  {
    id: "paths",
    level: 2,
    spec: "Resolve a dotted key path through own properties of a JSON object. A backslash escapes exactly the next character, including dot or backslash. Preserve empty segments. Return [true,value] for a hit including null, otherwise [false]. Dangling escape is invalid. Arrays may use numeric segments.",
    source:
      'export function solve(obj,path){const v=path.split(".").reduce((o,k)=>o?.[k],obj);return v?[true,v]:[false]}',
    visible: [
      [
        [{ "a.b": { c: 0 } }, "a\\.b.c"],
        [true, 0],
      ],
      [[{}, "missing"], [false]],
    ],
    hidden: [
      [
        [{ a: [null] }, "a.0"],
        [true, null],
      ],
      [[{}, "constructor"], [false]],
      [
        [{ "": { "x\\y": false } }, ".x\\\\y"],
        [true, false],
      ],
      [[{ a: "ok" }, "a\\"], [false]],
    ],
  },
  {
    id: "queue",
    level: 3,
    spec: "Replay ordered events on a FIFO queue. put,id enqueues only if neither queued nor leased. take,lease removes the front and leases it if the lease key is unused and queue nonempty, otherwise no-op. ack,lease removes that lease and frees its id. retry,lease returns that id to the tail and releases lease. Ignore unknown leases. Keys and ids are arbitrary nonempty strings in separate namespaces. Return [queuedIds,activeLeasePairs] with active [lease,id] pairs in acquisition order.",
    source:
      'export function solve(events){let q=[],l={};for(const [op,x] of events){if(op==="put")q.push(x);if(op==="take")l[x]=q.shift();if(op==="ack")delete l[x]}return [q,Object.entries(l)]}',
    visible: [
      [
        [
          [
            ["put", "a"],
            ["put", "b"],
            ["take", "t"],
            ["retry", "t"],
          ],
        ],
        [["b", "a"], []],
      ],
      [[[]], [[], []]],
    ],
    hidden: [
      [
        [
          [
            ["put", "i"],
            ["take", "i"],
            ["put", "i"],
            ["put", "b"],
            ["take", "i"],
            ["ack", "i"],
            ["put", "i"],
          ],
        ],
        [["b", "i"], []],
      ],
      [
        [
          [
            ["take", "t"],
            ["put", "x"],
            ["put", "x"],
            ["take", "9"],
            ["put", "y"],
            ["take", "1"],
            ["retry", "missing"],
          ],
        ],
        [
          [],
          [
            ["9", "x"],
            ["1", "y"],
          ],
        ],
      ],
      [
        [
          [
            ["put", "__proto__"],
            ["take", "__proto__"],
            ["retry", "__proto__"],
            ["take", "a"],
          ],
        ],
        [[], [["a", "__proto__"]]],
      ],
    ],
  },
  {
    id: "versions",
    level: 3,
    spec: "Compare two valid release strings and return -1,0,1. Core is one or more decimal components, compare numerically padding missing components with zero. Ignore +build suffix. Optional prerelease starts with the first hyphen, has dot-separated ASCII alphanumeric or hyphen identifiers, sorts before final. Compare identifiers left to right, purely numeric before other, numeric by value ignoring leading zeros, other by ASCII case-sensitive order. Shorter equal prefix prerelease sorts first. Decimal components may exceed safe integer precision.",
    source: "export function solve(a,b){return Math.sign(a.localeCompare(b))}",
    visible: [
      [["1.10", "1.2"], 1],
      [["1.0-rc", "1"], -1],
      [["1+build", "1.0"], 0],
    ],
    hidden: [
      [["9007199254740992", "9007199254740993"], -1],
      [["1-02", "1-2"], 0],
      [["1-a-b.1", "1-a-b.1.0"], -1],
      [["1-9", "1-A"], -1],
      [["1-Z", "1-a"], -1],
      [["1.0-x+pre", "1.0-x"], 0],
    ],
  },

  {
    id: "evidence",
    level: 4,
    spec: "Workhub-style gate. solve(required,tree,events) returns [verdict,usedIds]. Required keys are arbitrary strings, deduplicate in first order. Events [key,tree,seq,id,status] are unordered; ignore other trees and unrelated keys. Per key take highest integer seq; exact duplicate events count once, any disagreement of id OR status at highest seq is ambiguous. Missing, ambiguous or 'error' means review; exclude missing and ambiguous from usedIds but retain error. Include selected ids in required order. A definite 'fail' overrides review. Only nonempty complete 'pass' sets pass. Empty requirements review.",
    source:
      'export function solve(required,tree,events){return [events.every(e=>e[4]==="pass")?"pass":"fail",events.map(e=>e[3])]}',
    visible: [
      [
        [
          ["a"],
          "x",
          [
            ["a", "x", 1, "1", "fail"],
            ["a", "x", 2, "2", "pass"],
          ],
        ],
        ["pass", ["2"]],
      ],
      [
        [["b"], "x", []],
        ["review", []],
      ],
    ],
    hidden: [
      [
        [[], "x", []],
        ["review", []],
      ],
      [
        [
          ["a", "b", "a"],
          "t",
          [
            ["a", "t", 3, "x", "pass"],
            ["b", "t", 2, "y", "fail"],
            ["a", "t", 3, "z", "pass"],
          ],
        ],
        ["fail", ["y"]],
      ],
      [
        [
          ["__proto__", "b"],
          "x",
          [
            ["b", "x", 2, "q", "error"],
            ["__proto__", "x", 3, "p", "pass"],
            ["b", "z", 8, "w", "fail"],
            ["__proto__", "x", 3, "p", "pass"],
          ],
        ],
        ["review", ["p", "q"]],
      ],
      [
        [
          ["a"],
          "x",
          [
            ["a", "x", 1, "r", "fail"],
            ["a", "x", 1, "r", "pass"],
          ],
        ],
        ["review", []],
      ],
      [
        [
          ["a"],
          "x",
          [
            ["a", "x", 5, "p", "pass"],
            ["a", "x", 2, "f", "fail"],
            ["a", "x", 2, "q", "pass"],
          ],
        ],
        ["pass", ["p"]],
      ],
    ],
  },
  {
    id: "trace",
    level: 4,
    spec: "Workhub-style parallel run analytics. solve(lo,hi,events) returns [runningMs,approvalOnlyMs,idleMs,peakRunning]. Each event [time,id,state] sets that id to run, wait or off until its next event; initially off. Input unsorted, last input wins for equal (time,id). IDs arbitrary strings. Window [lo,hi); count earlier state. Running time counts union across ids, approvalOnly counts any wait with no run, idle otherwise. Peak is simultaneous running ids over positive-duration segments in window, never a transient at tied events. Empty/reversed window returns four zeros.",
    source:
      "export function solve(lo,hi,events){return [events.length,0,hi-lo,0]}",
    visible: [
      [
        [
          0,
          10,
          [
            [2, "a", "run"],
            [5, "a", "off"],
          ],
        ],
        [3, 0, 7, 1],
      ],
      [
        [
          0,
          5,
          [
            [1, "a", "wait"],
            [3, "b", "run"],
          ],
        ],
        [2, 2, 1, 1],
      ],
    ],
    hidden: [
      [
        [
          2,
          8,
          [
            [8, "c", "run"],
            [4, "a", "off"],
            [0, "a", "run"],
            [4, "b", "run"],
            [1, "c", "wait"],
          ],
        ],
        [6, 0, 0, 1],
      ],
      [
        [
          0,
          7,
          [
            [1, "__proto__", "run"],
            [1, "__proto__", "wait"],
            [4, "a", "run"],
            [2, "a", "wait"],
            [6, "a", "off"],
          ],
        ],
        [2, 4, 1, 1],
      ],
      [
        [
          2,
          9,
          [
            [6, "b", "off"],
            [-1, "b", "run"],
            [8, "a", "wait"],
            [4, "a", "run"],
          ],
        ],
        [6, 1, 0, 2],
      ],
      [
        [3, 1, []],
        [0, 0, 0, 0],
      ],
      [
        [
          1,
          4,
          [
            [1, "a", "run"],
            [1, "b", "run"],
            [1, "b", "off"],
            [4, "c", "run"],
          ],
        ],
        [3, 0, 0, 1],
      ],
    ],
  },
];
