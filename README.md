# VoxPad — Aplicativo Desktop de Soundpad Virtual 8D e Voz IA Feminina

Aplicativo desktop para Windows (**`.exe` portátil feito em Electron + Node.js + Web Audio API**), **100% gratuito e open-source**, criado para injetar efeitos sonoros personalizados, áudio espacial **8D / binaural** (como *"toc-toc"* no ouvido esquerdo e depois no direito) e **vozes neurais femininas em PT-BR** diretamente no microfone virtual — otimizado para **Discord** e **Valorant**, e pronto para trabalhar em cadeia com modificador de voz **RVC em tempo real (GPU NVIDIA)**.

---

## Sumário

1. [Novidades da Versão 2.0](#novidades-da-versão-20)
2. [Funcionalidades Principais](#funcionalidades-principais)
3. [Especificações Técnicas e Arquitetura (Portfólio)](#especificações-técnicas-e-arquitetura-portfólio)
4. [Decisões Arquiteturais (Por que App Desktop Electron e NÃO Docker)](#decisões-arquiteturais-por-que-app-desktop-electron-e-não-docker)
5. [Realidade Técnica: Áudio 8D Estéreo no Discord e no Valorant](#realidade-técnica-áudio-8d-estéreo-no-discord-e-no-valorant)
6. [Como Instalar e Usar no PC Gamer (Windows + RTX 3050 8GB)](#como-instalar-e-usar-no-pc-gamer-windows--rtx-3050-8gb)
7. [Como Gerar o Executável (.exe) ou Rodar em Desenvolvimento](#como-gerar-o-executável-exe-ou-rodar-em-desenvolvimento)
8. [Roadmap Futuro](#roadmap-futuro)

---

## Novidades da Versão 2.0

* **Aplicativo Desktop Nativo (`VoxPad-2.0.0-Portable.exe`):** roda como executável próprio no Windows (sem abrir abas no navegador e sem precisar instalar Node.js no PC de uso), com ícone próprio e **bandeja do sistema (*System Tray*)** para continuar respondendo aos atalhos globais mesmo minimizado durante partidas de Valorant.
* **Interface Redesenhada com Estados Claros (`ON / OFF`):**
  * **Barra de Controle Fixa no Rodapé:** mostra o tempo todo se o `MIC NA CALL` está **ON/OFF**, se o `FONE` está **ON/MUDO**, se o **Cabo Virtual** está conectado, medidores VU (`MIC / ESQ / DIR`) e botão **`■ PARAR TUDO`** com contador de sons ativos.
  * **Botões de Soundpad com Feedback Real:** exibem **`▶ TOCAR`** ou **`■ TOCANDO`** em verde com barra de progresso ao vivo, além de interruptor **`Sobrepor: ON / OFF`** (quando OFF, clicar novamente no botão tocando para o som imediatamente).
  * **Motor Espacial 8D Ao Vivo com Botão de Teste:** cada modo (*Órbita 8D*, *Esq ↔ Dir*, *Só Esquerda*, *Só Direita*, *Porta Valorant*, *Manual no Radar*) mostra indicador visual inequívoco de ativo/inativo, aplica imediatamente nos sons em execução e possui botão **`🔊 Testar Efeito 8D no Fone`**.
  * **Aba Dedicada `Áudio & Microfone`:** fluxo visual em 3 etapas (`1. Entrada Mic/RVC` ➔ `2. Saída p/ Discord & Valorant` ➔ `3. Seu Fone`) com chaves ON/OFF grandes e checklist rápido de Discord, Valorant e W-Okada RVC.

---

## Funcionalidades Principais

* **Roteamento Dual-Bus (Microfone Virtual + Monitor Local):** envia a mixagem (`Microfone/RVC + Soundpad + Voz IA`) para o microfone virtual (`VoiceMeeter` / `VB-Cable`) enquanto reproduz o retorno apenas no seu fone — com volumes independentes e **zero eco da sua própria voz**.
* **Motor Espacial 8D em Tempo Real (HRTF):**
  * **Órbita 8D 360°** ao redor da cabeça com velocidade ajustável e reverb de sala procedural.
  * **Ping-Pong (Esquerda ↔ Direita)**, **Só Esquerda (100% L)** e **Só Direita (100% R)**.
  * **Radar 2D Interativo:** arraste a fonte sonora ao redor da cabeça em tempo real enquanto o áudio ou a fala da IA está tocando.
  * **Modo "Atrás da Porta" (Otimizado para Chat Mono / Valorant):** aplica filtragem acústica de madeira + reflexão curta para enganar colegas de equipe mesmo quando o jogo converte o microfone para mono.
* **Upload Completo + Arrastar e Soltar de Áudios:** modal dedicado com **player de preview antes de salvar**, escolha de nome, categoria, cor, atalho global, volume e efeito 8D — além de arrastar e soltar direto no deck para envio individual ou em lote (`.mp3`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.opus`, `.webm` e `.flac`, com suporte total a acentuação UTF-8).
* **Presets Gerados Proceduralmente (Zero Peso no Git):** na primeira execução, o servidor sintetiza automaticamente 6 arquivos WAV estéreo (`48 kHz / 16-bit PCM`), incluindo **Toc-Toc 8D (Esq → Dir)** com atraso interaural binaural (~0,62 ms) e **Toc-Toc Porta (Valorant)**.
* **Voz IA Feminina Gratuita (Edge Neural TTS PT-BR HD):** 6 vozes neurais femininas **100% testadas e realistas** (*Thalita HD*, *Francisca*, *Ava HD*, *Emma HD*, *Vivienne HD* e *Seraphina HD* — incluindo 5 vozes `MultilingualNeural` de última geração que falam português fluido) sem chave de API, com ajuste de velocidade, tom (*pitch*), efeito 8D na fala, atalho `Ctrl+Enter` e opção de **salvar qualquer fala como botão permanente**.
* **Atalhos Globais Seguros para Riot Vanguard (Valorant):** no app desktop, utiliza `globalShortcut` nativo do Electron (baseado na API oficial Win32 `RegisterHotKey`, sem hooks `WH_KEYBOARD_LL` nem acesso à memória de jogos), funcionando em tela cheia (`Ctrl+Alt+Numpad1..9` e `Ctrl+Alt+Numpad0` para parar tudo).

---

## Especificações Técnicas e Arquitetura (Portfólio)

### Stack Tecnológica

| Camada | Tecnologia | Função |
| :--- | :--- | :--- |
| **Desktop Shell** | Electron 35 + `electron-builder` | Janela nativa Windows, System Tray, `backgroundThrottling: false`, atalhos globais nativos e empacotamento `.exe` portátil |
| **Backend Local** | Node.js (ESM nativo), Express 5 | API REST em `127.0.0.1`, persistência em `userData` do Windows, SSE de atalhos em tempo real |
| **Motor DSP / Áudio** | Web Audio API (`48 kHz`, `interactive`) | Mixagem Dual-Bus, `PannerNode` (HRTF), `StereoPannerNode`, `ConvolverNode`, `BiquadFilterNode`, `DynamicsCompressorNode`, `setSinkId()` |
| **Síntese Procedural** | JavaScript puro (`Float32Array` → PCM WAV) | Geração de efeitos WAV 48 kHz 16-bit estéreo com ITD binaural e reflexão acústica |
| **Voz IA (TTS)** | `msedge-tts` (Microsoft Edge Neural TTS) | Síntese neural feminina em PT-BR gratuita com controle SSML de velocidade e tom |
| **Upload & Dados** | Multer 2 + Atomic JSON Store | Validação de MIME/extensão, limite de 25 MB, escrita atômica (`.tmp` → `rename`) |
| **Interface** | HTML5, CSS3, ES Modules, HTML5 Canvas | Layout desktop com barra fixa de controle, medidores VU L/R/Mic e Radar 360° em tempo real |

### Fluxo de Sinal de Áudio (Pipeline DSP)

```mermaid
flowchart LR
    MIC["Microfone Físico / Saída W-Okada RVC"] --> MG["Mic Gain"]
    PAD["Soundpad (MP3/WAV) + Voz IA (Edge TTS)"] --> DF["BiquadFilter (Modo Porta)"]
    DF --> HRTF["PannerNode (HRTF 3D) + StereoPanner"]
    HRTF --> DRY["Dry Gain"]
    HRTF --> WET["Wet Gain -> ConvolverNode (Reverb Sala)"]

    MG --> VBUS["Virtual Mic Bus + DynamicsCompressor (Limiter)"]
    DRY --> VBUS
    WET --> VBUS

    DRY --> MBUS["Monitor Bus (Sem eco do Mic)"]
    WET --> MBUS

    VBUS --> VSINK["MediaStreamDest -> setSinkId(VoiceMeeter / VB-Cable)"]
    MBUS --> MSINK["MediaStreamDest -> setSinkId(Fone de Ouvido)"]
    VSINK --> APPS["Discord & Valorant (Microfone Virtual)"]
```

### Estrutura do Projeto

```text
voxpad/
├── electron/
│   └── main.js                  # Janela desktop, System Tray, permissões de mídia e hotkeys nativas
├── server/
│   ├── index.js                 # Servidor Express embarcado (Electron ou modo web) + SSE
│   ├── routes/
│   │   ├── sounds.js            # API REST CRUD e upload seguro de áudios (UTF-8)
│   │   └── tts.js               # API de síntese de voz IA feminina e salvamento em botão
│   └── services/
│       ├── presets.js           # Sintetizador procedural de WAVs estéreo 48kHz (Toc-Toc 8D, etc.)
│       ├── store.js             # Persistência atômica em JSON (suporte a userData do Windows)
│       ├── tts-service.js       # Integração Microsoft Edge Neural TTS com escape SSML/XML
│       └── hotkeys.js           # Fallback Win32 RegisterHotKey para execução fora do Electron
├── public/
│   ├── index.html               # Interface desktop 2.0 (Deck + Voz IA, Áudio & Mic, Control Dock)
│   ├── css/styles.css           # Design system dark studio com estados claros ON/OFF
│   └── js/
│       ├── audio-engine.js      # Motor DSP Dual-Bus 8D + progresso por botão + teste espacial
│       ├── radar-canvas.js      # Canvas HiDPI interativo 360° com rastro de movimento
│       └── app.js               # Controlador da interface, SSE, upload modal e sincronia de estados
├── scripts/
│   └── generate-icon.js         # Gerador procedural dos ícones PNG e ICO multi-resolução
├── build/                       # Ícones do aplicativo (icon.png e icon.ico)
├── iniciar.bat                  # Atalho de 1 clique no Windows
├── package.json
└── README.md
```

---

## Decisões Arquiteturais (Por que App Desktop Electron e NÃO Docker)

1. **Por que NÃO Docker no Windows:** o Docker Desktop no Windows executa containers dentro de uma VM Linux (WSL2), sem acesso nativo aos dispositivos de áudio WASAPI do Windows (`VoiceMeeter`, `VB-Cable`, microfone e fone), além de consumir RAM/CPU de virtualização enquanto o **Valorant** está aberto.
2. **Por que Electron (`.exe` portátil):** permite distribuir um único executável Windows sem exigir Node.js no computador final, libera reprodução imediata de áudio (`autoplay-policy`), mantém o processamento 8D rodando sem queda de FPS em segundo plano (`backgroundThrottling: false`) e oferece ícone na bandeja do Windows com atalhos globais nativos compatíveis com o **Riot Vanguard**.

---

## Realidade Técnica: Áudio 8D Estéreo no Discord e no Valorant

* **Valorant (Vivox):** o chat de voz do jogo converte toda entrada de microfone para **MONO**. Os efeitos e a voz IA saem normalmente, mas a separação esquerda/direita é somada pelo jogo. **Solução integrada:** use o preset **Toc-Toc Porta (Valorant)** ou o efeito **Porta (Valorant)**, que simula batida abafada em porta de madeira e engana até em mono.
* **Discord (Microfone Padrão):** também converte microfone para mono e aplica supressão de ruído agressiva — desative os filtros indicados abaixo para preservar qualidade máxima.
* **Onde o 8D Estéreo Esquerda ↔ Direita funciona 100%:** no seu fone (monitor local), gravações/lives (OBS), compartilhamento de áudio de janela no Discord e via Bot de voz estéreo no Discord (roadmap).

---

## Como Instalar e Usar no PC Gamer (Windows + RTX 3050 8GB)

### Passo 1 — Instalar o Cabo de Áudio Virtual Gratuito

* **Para usar Soundpad + Voz IA TTS + Voz Feminina em Tempo Real (RVC):** instale o **VoiceMeeter** ([vb-audio.com/Voicemeeter](https://vb-audio.com/Voicemeeter/)) **e** o **VB-Audio Virtual Cable** ([vb-audio.com/Cable](https://vb-audio.com/Cable/)). Reinicie o Windows após instalar.
* **Para usar apenas Soundpad + 8D + Voz IA TTS (sem RVC):** apenas o **VB-Audio Virtual Cable** já resolve.

### Passo 2 — Abrir o VoxPad

* **Pelo Executável Portátil (mais fácil):** baixe o `VoxPad-2.0.0-Portable.exe` na aba **Releases** do GitHub e dê duplo clique (não precisa instalar Node.js).
* **Pelo Código-Fonte (Git):**
  ```bash
  git clone https://github.com/Gabriel-Weberson/voxpad.git
  ```
  Entre na pasta `voxpad` e dê duplo clique em **`iniciar.bat`**.

### Passo 3 — Configurar o Áudio dentro do VoxPad

1. Clique na aba **`🎙️ Áudio & Microfone`**.
2. Em **1. Microfone de Entrada**, escolha seu microfone (ou `CABLE Output` se estiver usando o W-Okada RVC) e ligue a chave **ON**.
3. Em **2. Saída p/ Discord & Valorant**, selecione `CABLE Input` (ou `VoiceMeeter Input`) — o indicador mudará para verde (**CONECTADO**).
4. Em **3. Seu Fone**, deixe **ON** para ouvir os efeitos sem eco da sua própria voz.

### Passo 4 — Voz Feminina em Tempo Real (W-Okada RVC na RTX 3050 8GB)

1. Baixe a versão portátil **Windows + NVIDIA CUDA** do **W-Okada Voice Changer** (`MMVCServerSIO_win_onnxgpu-cuda`) nas Releases oficiais do projeto.
2. Carregue um modelo `.pth` de voz feminina em português.
3. **Ajustes recomendados para RTX 3050 8GB:**
   * **GPU:** `RTX 3050 (CUDA)`
   * **F0 Detector:** `rmvpe` (melhor qualidade) ou `fcpe` (menor latência)
   * **Chunk:** `192` ou `256` | **Extra:** `8192`
   * **Tune (Pitch):** `+10` a `+12` (masculino → feminino)
   * **Entrada:** seu microfone físico | **Saída:** `CABLE Input`
4. No VoxPad: **Entrada Mic** = `CABLE Output` (**ON**) → **Saída Virtual** = `VoiceMeeter Input` → no Discord/Valorant selecione `VoiceMeeter Output`.

### Passo 5 — Configuração Obrigatória no Discord e no Valorant

* **Discord (`Voz e Vídeo`):** selecione `CABLE Output` (ou `VoiceMeeter Output`) como entrada e **DESATIVE** *Supressão de Ruído (Krisp → Nenhum)*, *Cancelamento de Eco* e *Controle Automático de Ganho*.
* **Valorant (`Áudio → Chat de Voz`):** selecione `CABLE Output` (ou `VoiceMeeter Output`). Use `Ctrl+Alt+Numpad1..9` para disparar sons durante a partida e `Ctrl+Alt+Numpad0` para parar tudo na hora.

---

## Como Gerar o Executável (.exe) ou Rodar em Desenvolvimento

Pré-requisito: [Node.js LTS](https://nodejs.org/) (v18+).

```bash
# Instalar dependências
npm install

# Rodar como aplicativo desktop (Electron)
npm start

# Rodar apenas em modo navegador local (opcional)
npm run start:web

# Gerar o executável portátil Windows (dist/VoxPad-2.0.0-Portable.exe)
npm run build:win
```

---

## Roadmap Futuro

* [ ] **Módulo Opcional de Bot Discord Estéreo (`@discordjs/voice`):** transmissão Opus `48 kHz` estéreo real direto em canais de voz.
* [ ] **Motor TTS Offline (Piper / Kokoro):** alternativa 100% offline ao Edge TTS.
* [ ] **Integração direta de controle com W-Okada (HTTP API):** alternar modelos RVC sem sair do VoxPad.

---

## Licença

Distribuído sob a licença **MIT**. Consulte o arquivo [LICENSE](./LICENSE).
