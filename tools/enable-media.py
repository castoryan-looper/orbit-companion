"""Opt-in local FFmpeg setup; no executable or user data is uploaded with releases."""
from pathlib import Path
import os,sys,subprocess
try:
    import imageio_ffmpeg
except ImportError:
    subprocess.run([sys.executable,'-m','pip','install','--user','imageio-ffmpeg==0.6.0'],check=True)
    import imageio_ffmpeg
exe=Path(imageio_ffmpeg.get_ffmpeg_exe()).resolve()
subprocess.run([str(exe),'-version'],check=True,stdout=subprocess.DEVNULL)
r=Path(os.environ['LOCALAPPDATA'])/'OrbitCompanion';r.mkdir(exist_ok=True)
(r/'media-ffmpeg.path').write_text(str(exe),encoding='utf-8')
print('Local media preview enabled. Restart Orbit bridge to apply. Original files and pairing unchanged.')
