// Parses `git diff` output into files, hunks and numbered lines for the code view.

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx' | 'note';
  text: string;
  old?: number;
  new?: number;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export type FileStatus = 'added' | 'deleted' | 'modified' | 'renamed';

export interface DiffFile {
  path: string;
  oldPath?: string;
  status: FileStatus;
  binary: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

function unquote(p: string): string {
  if (p.startsWith('"') && p.endsWith('"')) {
    return p.slice(1, -1).replace(/\\(["\\])/g, '$1').replace(/\\t/g, '\t').replace(/\\n/g, '\n');
  }
  return p;
}

function stripPrefix(p: string): string {
  const s = unquote(p.trim());
  return s.replace(/^[ab]\//, '');
}

export function parseDiff(patch: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  let oldLeft = 0; // lines the hunk header announced and that have not come yet
  let newLeft = 0;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) {
      const m = /^diff --git ("?a\/.*?"?) ("?b\/.*"?)$/.exec(line);
      file = {
        path: m ? stripPrefix(m[2]) : line.slice(11),
        oldPath: m ? stripPrefix(m[1]) : undefined,
        status: 'modified',
        binary: false,
        additions: 0,
        deletions: 0,
        hunks: [],
      };
      files.push(file);
      hunk = null;
      continue;
    }
    if (!file) continue;
    const h = HUNK.exec(line);
    if (h) {
      oldNo = Number(h[1]);
      newNo = Number(h[3]);
      oldLeft = h[2] === undefined ? 1 : Number(h[2]);
      newLeft = h[4] === undefined ? 1 : Number(h[4]);
      hunk = { header: line, lines: [] };
      file.hunks.push(hunk);
      continue;
    }
    if (!hunk) {
      if (line.startsWith('new file mode')) file.status = 'added';
      else if (line.startsWith('deleted file mode')) file.status = 'deleted';
      else if (line.startsWith('rename from ')) {
        file.status = 'renamed';
        file.oldPath = unquote(line.slice(12));
      } else if (line.startsWith('rename to ')) file.path = unquote(line.slice(10));
      else if (line.startsWith('Binary files ')) file.binary = true;
      else if (line.startsWith('+++ ') && !line.endsWith('/dev/null')) file.path = stripPrefix(line.slice(4));
      continue;
    }
    if (line.startsWith('+')) {
      hunk.lines.push({ kind: 'add', text: line.slice(1), new: newNo++ });
      file.additions++;
      newLeft--;
    } else if (line.startsWith('-')) {
      hunk.lines.push({ kind: 'del', text: line.slice(1), old: oldNo++ });
      file.deletions++;
      oldLeft--;
    } else if (line.startsWith(' ') || (line === '' && oldLeft > 0 && newLeft > 0)) {
      // An empty context line may have lost its leading space (copied patches).
      hunk.lines.push({ kind: 'ctx', text: line.slice(1), old: oldNo++, new: newNo++ });
      oldLeft--;
      newLeft--;
    } else if (line.startsWith('\\')) {
      hunk.lines.push({ kind: 'note', text: line.slice(1).trim() });
    }
  }
  for (const f of files) {
    if (f.status !== 'renamed') f.oldPath = undefined;
  }
  return files;
}
