export type WhisperModelId = 'tiny.en' | 'base.en' | 'small.en';

export const WHISPER_MODELS: {
  id: WhisperModelId;
  label: string;
  blurb: string;
  filename: string;
  url: string;
}[] = [
  {
    id: 'tiny.en',
    label: 'Tiny (EN)',
    blurb: '~75 MB · fastest; rough drafts in quiet rooms',
    filename: 'ggml-tiny.en.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin',
  },
  {
    id: 'base.en',
    label: 'Base (EN)',
    blurb: '~142 MB · balanced default for most sermons',
    filename: 'ggml-base.en.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin',
  },
  {
    id: 'small.en',
    label: 'Small (EN)',
    blurb: '~466 MB · best in-app accuracy for sermons (slower)',
    filename: 'ggml-small.en.bin',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin',
  },
];
