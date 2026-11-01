import { describe, expect, it } from 'vitest';
import { parseDiff } from './diff';

const PATCH = `diff --git a/main.go b/main.go
index 1111111..2222222 100644
--- a/main.go
+++ b/main.go
@@ -1,3 +1,4 @@
 package main

-func main() {}
+func main() {
+	println(1)
+}
diff --git a/old name.txt b/new name.txt
similarity index 90%
rename from old name.txt
rename to new name.txt
diff --git a/img.png b/img.png
new file mode 100644
Binary files /dev/null and b/img.png differ
diff --git a/new.go b/new.go
new file mode 100644
--- /dev/null
+++ b/new.go
@@ -0,0 +1,1 @@
+package main
\\ No newline at end of file
`;

describe('parseDiff', () => {
  const files = parseDiff(PATCH);

  it('finds every file with its status', () => {
    expect(files.map((f) => [f.path, f.status, f.binary])).toEqual([
      ['main.go', 'modified', false],
      ['new name.txt', 'renamed', false],
      ['img.png', 'added', true],
      ['new.go', 'added', false],
    ]);
    expect(files[1].oldPath).toBe('old name.txt');
  });

  it('counts and numbers lines like git', () => {
    const main = files[0];
    expect([main.additions, main.deletions]).toEqual([3, 1]);
    const lines = main.hunks[0].lines;
    expect(lines[2]).toEqual({ kind: 'del', text: 'func main() {}', old: 3 });
    expect(lines[3]).toEqual({ kind: 'add', text: 'func main() {', new: 3 });
    expect(lines[5]).toEqual({ kind: 'add', text: '}', new: 5 });
    expect(files[3].hunks[0].lines.at(-1)).toEqual({ kind: 'note', text: 'No newline at end of file' });
  });
});
