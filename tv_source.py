"""Remux phone HLS samples on the original presentation clock without re-encoding."""
import json
import math
import subprocess


def assemble(parts, work):
    tracks = {"audio": [], "video": [], "audiovideo": []}
    cues = []
    for index, part in enumerate(parts):
        if part.stem != f"{index:08d}":
            raise ValueError("Missing part")
        with part.open("rb") as src:
            meta = json.loads(src.readline())
            cues.extend(meta["cues"])
            for n, seg in enumerate(meta["segments"]):
                start, end = float(seg["start"]), float(seg["end"])
                size = int(seg["size"])
                if (not math.isfinite(start) or not 0 < end-start <= 120
                        or not 0 < size <= part.stat().st_size - src.tell()):
                    raise ValueError("Invalid TV sample")
                filename = f"sample-{index}-{n}.mp4"
                with (work / filename).open("wb") as dest:
                    while size:
                        block = src.read(min(size, 1024**2))
                        if not block:
                            raise ValueError("Truncated sample")
                        dest.write(block)
                        size -= len(block)
                tracks[seg["type"]].append((start,end,filename))
    groups = [tracks["audiovideo"]] if tracks["audiovideo"] else [tracks["video"],tracks["audio"]]
    if not all(groups):
        raise ValueError("Missing video or audio")
    start = float(meta["start"])
    end = min(max(s[1] for s in group) for group in groups)
    if meta.get("final"):
        end = min(end,max(start+0.25,float(meta["clock"])))
    cmd = ["ffmpeg","-nostdin","-v","error"]
    for i, group in enumerate(groups):
        seq = sorted(seg for seg in group if seg[0] < end and seg[1] > start)
        if not seq:
            raise ValueError("Empty track")
        listing = work / f"stream-{i}.txt"
        with listing.open("w") as out:
            for j,(at,until,name) in enumerate(seq):
                duration = (seq[j+1][0] if j+1<len(seq) else until)-at
                out.write(f"file {name}\nduration {duration:.6f}\n")
        cmd += ["-itsoffset",f"{seq[0][0]-start:.6f}","-protocol_whitelist","file",
                "-format_whitelist","concat,mov,mp4,m4a,3gp,3g2,mj2",
                "-f","concat","-safe","1","-i",str(listing)]
    # Separate audio renditions can start a whole fragment before the video GOP.
    # Drop pre-roll audio packets without shifting the picture or subtitle clock.
    cmd += ["-bsf:a","noise=amount=0:drop='lt(pts,0)'"]
    cmd += ["-map","0:v:0","-map",f"{len(groups)-1}:a:0","-c","copy",
            "-t",f"{end-start:.6f}","-f","matroska",str(work/"input")]
    subprocess.run(cmd,check=True,timeout=600)
    return cues
