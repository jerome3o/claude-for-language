import { describe, expect, it } from 'vitest';
import {
  WATCH_FILE_MAX_BYTES,
  formatFileSize,
  isWatchFileId,
  watchFileCantPlay,
  watchFileExtension,
  watchFileProblem,
  watchFileTitle,
  watchStatusLine,
} from './index';
import { compactSourceLine, sourcePath } from '../real-voices';
import { recordingSourceHref, recordingSourceLine } from '../recording-cards';

describe('📺 Watch video files', () => {
  it('tells his files from YouTube ids and audio uploads', () => {
    expect(isWatchFileId('uv_0123456789abcdef01234567')).toBe(true);
    expect(isWatchFileId('ua_0123456789abcdef01234567')).toBe(false);
    expect(isWatchFileId('dQw4w9WgXcQ')).toBe(false);
    expect(isWatchFileId('uv_')).toBe(false);
    expect(isWatchFileId(null)).toBe(false);
  });

  it('takes mp4 / m4v / mov / webm / mkv by name, else by type', () => {
    expect(watchFileExtension('第1集.MP4', null)).toBe('mp4');
    expect(watchFileExtension('ep.m4v', '')).toBe('m4v');
    expect(watchFileExtension('ep.mov', 'video/quicktime')).toBe('mov');
    expect(watchFileExtension('ep.mkv', '')).toBe('mkv');
    expect(watchFileExtension('ep.webm', null)).toBe('webm');
    expect(watchFileExtension('video', 'video/x-matroska')).toBe('mkv');
    expect(watchFileExtension('video', 'video/webm; codecs=vp9')).toBe('webm');
    expect(watchFileExtension('ep.avi', 'video/x-msvideo')).toBeNull();
    expect(watchFileExtension('song.mp3', 'audio/mpeg')).toBeNull();
  });

  it('says why a file cannot be added', () => {
    expect(watchFileProblem({ name: 'a.mp4', mime: 'video/mp4', bytes: 1_000_000 })).toBeNull();
    expect(watchFileProblem({ name: 'a.avi', mime: '', bytes: 10 })).toMatch(/mp4, m4v, mov, webm or mkv/);
    expect(watchFileProblem({ name: 'a.mp4', mime: '', bytes: 0 })).toMatch(/empty/);
    expect(watchFileProblem({ name: 'a.mkv', mime: '', bytes: WATCH_FILE_MAX_BYTES })).toBeNull();
    expect(watchFileProblem({ name: 'a.mkv', mime: '', bytes: WATCH_FILE_MAX_BYTES + 1 })).toBe(
      'This file is 4.0 GB — video files up to 4.0 GB can be added. A smaller copy (720p) or one episode at a time works.',
    );
    expect(watchFileProblem({ name: 'a.mp4', mime: '', bytes: 5, durationMs: 301 * 60_000 })).toMatch(/301 minutes long .* 300 minutes/);
  });

  it('sizes, titles and the can’t-play box', () => {
    expect(formatFileSize(1536)).toBe('2 KB');
    expect(formatFileSize(5 * 1048576)).toBe('5.0 MB');
    expect(formatFileSize(350 * 1048576)).toBe('350 MB');
    expect(formatFileSize(1.25 * 1024 ** 3)).toBe('1.3 GB');
    expect(watchFileTitle('小欢喜.EP01.1080p_x264.mkv')).toBe('小欢喜 EP01 1080p x264');
    expect(watchFileTitle('.mp4')).toBe('My video');
    expect(watchFileCantPlay('mkv', 'web').headline).toBe('This browser can’t play .mkv files');
    expect(watchFileCantPlay('mov', 'lab').headline).toBe('The phone can’t play this .mov file');
  });

  it('an unfinished upload has its own status line', () => {
    expect(watchStatusLine({ status: 'uploading' })).toBe('Upload not finished — pick the file again to resume');
  });

  it('Real voices and cards open a video file in the Watch player', () => {
    expect(sourcePath('upload', 'uv_abc', 1234.6, 'web')).toBe('/watch/uv_abc?at=1235');
    expect(sourcePath('upload', 'uv_abc', 0, 'lab')).toBe('/watch/uv_abc?at=0');
    expect(sourcePath('upload', 'ua_abc', 5, 'web')).toBe('/real-voices/source?src=upload%3Aua_abc&at=5');
    expect(recordingSourceHref({ recording_ref: 'upload:uv_abc', recording_at_ms: 62000 }, 'web')).toBe('/watch/uv_abc?at=62000');
    expect(recordingSourceLine({ recording_ref: 'upload:uv_abc', recording_title: '第一集', recording_at_ms: 62000 })).toBe('📺 From 第一集 · 1:02');
    expect(recordingSourceLine({ recording_ref: 'upload:uv_abc', recording_title: null, recording_at_ms: null })).toBe('📺 From a video');
    const seg = { i: 0, start_ms: 0, end_ms: 1, text: '你好', pinyin: null, english: null, speaker: null };
    expect(compactSourceLine({ kind: 'upload', source_id: 'uv_abc', label: '小欢喜', title: '第一集', segment: seg })).toBe('my video · 小欢喜 · 第一集');
    expect(compactSourceLine({ kind: 'upload', source_id: 'ua_abc', label: null, title: '第一课', segment: seg })).toBe('my audio · 第一课');
  });
});
