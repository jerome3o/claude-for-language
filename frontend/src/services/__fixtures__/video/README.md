# Video fixtures (synthetic)

Two-second files made with ffmpeg from its test pattern and a 440 Hz tone — no real media. They test
pulling the audio track out of a video on the device (`../../videoTrack.ts`). Re-make them with:

```bash
V="-f lavfi -i testsrc=size=64x36:rate=10:duration=2 -f lavfi -i sine=frequency=440:sample_rate=44100:duration=2"
ffmpeg $V -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 48k -ac 1 clip.mp4
ffmpeg $V -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 48k -ac 1 -movflags +faststart clip-faststart.mp4
ffmpeg $V -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 48k -ac 2 clip.mov
ffmpeg $V -c:v libx264 -pix_fmt yuv420p -c:a aac -b:a 48k -ac 1 clip.mkv
ffmpeg $V -c:v libvpx -b:v 50k -c:a libopus -b:a 24k clip.webm
ffmpeg $V -c:v libx264 -pix_fmt yuv420p -c:a libmp3lame -b:a 32k -ac 1 clip-mp3.mkv
```
