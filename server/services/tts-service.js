import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

/**
 * 100% live-verified FREE Microsoft Edge Neural female voices that speak PT-BR.
 * MultilingualNeural voices are Microsoft's latest generation and sound dramatically
 * more human and expressive than legacy neural voices.
 */
export const FEMALE_AI_VOICES = [
  {
    id: 'pt-BR-ThalitaMultilingualNeural',
    label: 'Thalita HD (PT-BR Realista)',
    style: 'Brasileira jovem, natural e expressiva (Recomendada)',
    locale: 'pt-BR'
  },
  {
    id: 'pt-BR-FranciscaNeural',
    label: 'Francisca (PT-BR)',
    style: 'Brasileira clara e articulada',
    locale: 'pt-BR'
  },
  {
    id: 'en-US-AvaMultilingualNeural',
    label: 'Ava HD (Estilo Streamer)',
    style: 'Jovem, animada e fluida em PT-BR',
    locale: 'en-US'
  },
  {
    id: 'en-US-EmmaMultilingualNeural',
    label: 'Emma HD (Suave)',
    style: 'Calma, doce e super natural em PT-BR',
    locale: 'en-US'
  },
  {
    id: 'fr-FR-VivienneMultilingualNeural',
    label: 'Vivienne HD (Expressiva)',
    style: 'Timbre elegante e realista em PT-BR',
    locale: 'fr-FR'
  },
  {
    id: 'de-DE-SeraphinaMultilingualNeural',
    label: 'Seraphina HD (Firme)',
    style: 'Timbre envolvente e limpo em PT-BR',
    locale: 'de-DE'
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
 * Includes automatic single retry for transient WebSocket hiccups.
 */
export async function synthesizeSpeech({ text, voice, rate = 0, pitch = 0 }) {
  const cleanText = String(text || '').trim().slice(0, 450);
  if (!cleanText) {
    throw new Error('Digite um texto para a voz de IA falar.');
  }

  const chosenVoice = ALLOWED_VOICES.has(voice) ? voice : 'pt-BR-ThalitaMultilingualNeural';
  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt++) {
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
      if (buffer.length > 0) {
        return buffer;
      }
      lastError = new Error('A síntese de voz retornou áudio vazio.');
    } catch (err) {
      lastError = err;
    } finally {
      try {
        tts.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  const rawMsg = String(lastError?.message || '');
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|timeout|socket|network|getaddrinfo|WebSocket/i.test(rawMsg)) {
    throw new Error('Sem conexão com o serviço de voz (Microsoft Edge TTS). Verifique sua internet e tente novamente.');
  }
  throw new Error(rawMsg || 'Falha ao gerar voz de IA. Tente novamente.');
}
