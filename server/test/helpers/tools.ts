import fs from 'node:fs';
import path from 'node:path';

/**
 * Faux outils externes (scripts shell), pour tester le panneau sans FFmpeg ni 7-Zip. Le contenu
 * du fichier traité dit au faux 7-Zip quoi faire : `ok`, `plusieurs`, `chiffre` ou `casse`.
 */

function script(dir: string, name: string, body: string): string {
  const file = path.join(dir, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, `#!/bin/sh\n${body}`, { mode: 0o755 });
  return file;
}

export const fakeSevenZip = (dir: string) =>
  script(
    dir,
    '7zz',
    `[ "$1" = i ] && exit 0
for last; do :; done
kind=$(cat "$last")
if [ "$1" = l ]; then
  [ "$kind" = chiffre ] && printf 'Path = a\\nSize = 5\\nEncrypted = +\\n' || printf 'Path = a\\nSize = 400\\nEncrypted = -\\nPath = b\\nSize = 100\\n'
  exit 0
fi
for arg; do case "$arg" in -o*) out=\${arg#-o};; esac; done
echo ' 42%'
echo film > "$out/Film.mkv"
[ "$kind" = casse ] && { echo 'ERROR: Data Error' >&2; exit 2; }
ln -s /etc/passwd "$out/lien"
[ "$kind" = plusieurs ] && echo texte > "$out/Lisez-moi.txt"
exit 0
`,
  );

/** `ffprobe` renvoie toujours la même vidéo HEVC + DTS + AAC. */
export const fakeFfprobe = (dir: string) =>
  script(
    dir,
    'ffprobe',
    `[ "$1" = -version ] && exit 0
for last; do :; done
grep -q illisible "\${last#file:}" && exit 1
cat <<'JSON'
{"format":{"duration":"120.5"},"streams":[
{"index":0,"codec_type":"video","codec_name":"hevc","profile":"Main 10","level":120,"pix_fmt":"yuv420p10le","width":3840,"height":2160},
{"index":1,"codec_type":"audio","codec_name":"dts","channels":6,"tags":{"language":"fre","title":"VFF"}},
{"index":2,"codec_type":"audio","codec_name":"aac","channels":2,"tags":{"language":"und"}}]}
JSON
`,
  );

/** `ffmpeg` écrit ses arguments, puis reste ouvert si le fichier contient « long ». */
export const fakeFfmpeg = (dir: string) =>
  script(
    dir,
    'ffmpeg',
    `[ "$1" = -version ] && exit 0
input=''; previous=''
for arg; do [ "$previous" = -i ] && input=\${arg#file:}; previous=$arg; done
grep -q vide "$input" && exit 1
echo "$@"
grep -q long "$input" && exec sleep 30
exit 0
`,
  );
