import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export const FEMALE_AI_VOICES = [
  {
    id: 'pt-BR-FranciscaNeural',
    label: 'Francisca (PT-BR)',
    style: 'Natural e expressiva',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-ThalitaMultilingualNeural',
    label: 'Thalita (PT-BR Jovem)',
    style: 'Jovem, dinâmica e multilíngue',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-GiovannaNeural',
    label: 'Giovanna (PT-BR)',
    style: 'Suave e clara',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-BrendaNeural',
    label: 'Brenda (PT-BR)',
    style: 'Animada e descontraída',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-LeticiaNeural',
    label: 'Letícia (PT-BR)',
    style: 'Leve e amigável',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-ElzaNeural',
    label: 'Elza (PT-BR)',
    style: 'Firme e articulada',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-ManuelaNeural',
    label: 'Manuela (PT-BR)',
    style: 'Calma e acolhedora',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-YaraNeural',
    label: 'Yara (PT-BR)',
    style: 'Grave e madura',
    locale: 'pt-BR'
  },
  {
    id: 'en-US-AvaMultilingualNeural',
    label: 'Ava (EN-US / PT-BR)',
    style: 'Multilíngue estilo streamer',
    locale: 'en-US'
  }
];

const ALLOWED_VOICES = new Set(FEMALE_AI_VOICES.map((v) => v.id));

function escapeXml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function clampRate(ratePct) {
  const num = Math.max(-40, Math.min(60, Math.round(Number(ratePct) || 0)));
  return `${num >= 0 ? '+' : ''}${num}%`;
}

function clampPitch(pitchHz) {
  const num = Math.max(-25, Math.min(35, Math.round(Number(pitchHz) || 0)));
  return `${num >= 0 ? '+' : ''}${num}Hz`;
}

/**
 * Synthesizes natural neural speech using Microsoft Edge TTS (100% free, no API key).
 * Returns an MP3 Buffer ready for direct Web Audio playback or disk persistence.
 */
export async function synthesizeSpeech({ text, voice, rate = 0, pitch = 0 }) {
  const cleanText = String(text || '').trim().slice(0, 450);
  if (!cleanText) {
    throw new Error('Digite um texto para a voz de IA falar.');
  }

  const chosenVoice = ALLOWED_VOICES.has(voice) ? voice : 'pt-BR-FranciscaNeural';
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 10000, synthesisTimeoutMs: 25000 });

  try {
    await tts.setMetadata(chosenVoice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const prosody = {
      rate: clampRate(rate),
      pitch: clampPitch(pitch)
    };

    const { audioStream } = tts.toStream(escapeXml(cleanText), prosody);
    const chunks = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    const buffer = Buffer.concat(chunks);
    if (buffer.length === 0) {
      throw new Error('A síntese de voz retornou áudio vazio. Verifique a conexão com a internet.');
    }
    return buffer;
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore socket close error
    }
  }
}
