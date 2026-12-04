import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

from tv_source import assemble


@unittest.skipUnless(shutil.which('ffmpeg') and shutil.which('ffprobe'), 'ffmpeg required')
class TVSourceTests(unittest.TestCase):
    def test_independent_tracks_and_resume(self):
        with tempfile.TemporaryDirectory() as directory:
            work = Path(directory)
            def make(source, codec):
                return subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i',source,
                    '-t','1','-c',codec,'-movflags','+frag_keyframe+empty_moov','-f','mp4','pipe:1'])
            picture = make('testsrc2=size=160x90:rate=25','libx264')
            audio = make('sine=frequency=440:sample_rate=48000','aac')
            parts = []
            def add(items,final=False):
                meta = dict(start=100,clock=101.6,final=final,
                    cues=[[200,700,'Guten Tag!']] if final else [],
                    segments=[dict(type=t,start=s,end=s+1,size=len(blob)) for t,s,blob in items])
                p = work / f'{len(parts):08d}.part'
                p.write_bytes(json.dumps(meta).encode()+b'\n'+b''.join(i[2] for i in items)+b'\0')
                parts.append(p)
            add([('audio',99.1,audio),('video',100,picture),('audio',100.1,audio)])
            add([('video',101,picture),('audio',101.1,audio)])
            for final in (False,True):
                if final:
                    add([],True)
                cues = assemble(parts,work)
                self.assertEqual(bool(cues),final)
                probe = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries',
                    'stream=codec_name,start_time:format=duration','-of','json',str(work/'input')]))
                self.assertEqual([s['codec_name'] for s in probe['streams']],['h264','aac'])
                self.assertLess(float(probe['streams'][0]['start_time']),0.15)
                self.assertAlmostEqual(float(probe['format']['duration']),1.6 if final else 2,delta=0.2)
                (work/'input').unlink()
