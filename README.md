# VoxPad — Soundpad Virtual, Motor de Áudio Espacial 8D e Voz IA Feminina

Aplicação desktop/web local **100% gratuita e open-source** construída em **Node.js + Web Audio API** para injetar efeitos sonoros personalizados, áudio espacial **8D / binaural** (como *"toc-toc"* no ouvido esquerdo e depois no direito) e **vozes neurais femininas em PT-BR** diretamente no microfone virtual do Windows — otimizada para uso real em **Discord** e **Valorant**, e pronta para trabalhar em cadeia com modificador de voz **RVC em tempo real (GPU NVIDIA)**.

---

## Sumário

1. [Funcionalidades Principais](#funcionalidades-principais)
2. [Especificações Técnicas e Arquitetura (Portfólio)](#especificações-técnicas-e-arquitetura-portfólio)
3. [Decisões Arquiteturais (Por que NÃO usamos Docker aqui)](#decisões-arquiteturais-por-que-não-usamos-docker-aqui)
4. [Realidade Técnica: Áudio 8D Estéreo no Discord e no Valorant](#realidade-técnica-áudio-8d-estéreo-no-discord-e-no-valorant)
5. [Tutorial Completo de Instalação no PC Gamer (Windows + RTX 3050 8GB)](#tutorial-completo-de-instalação-no-pc-gamer-windows--rtx-3050-8gb)
6. [Como Versionar e Subir para o GitHub](#como-versionar-e-subir-para-o-github)
7. [Roadmap Futuro](#roadmap-futuro)

---

## Funcionalidades Principais

* **Roteamento Dual-Bus (Microfone Virtual + Monitor Local):** envia a mixagem (`Microfone/RVC + Soundpad + Voz IA`) para o microfone virtual (`VoiceMeeter` / `VB-Cable`) enquanto toca o monitor apenas no seu fone — com controle de volume independente e **zero eco da sua própria voz**.
* **Motor Espacial 8D em Tempo Real (HRTF):**
  * **Órbita 8D 360°** ao redor da cabeça com velocidade ajustável e reverb de sala procedural.
  * **Ping-Pong (Esquerda ↔ Direita)**, **Fixo Esquerda (100% L)** e **Fixo Direita (100% R)**.
  * **Radar 2D Interativo:** arraste a fonte sonora ao redor da cabeça em tempo real enquanto o áudio ou a fala da IA está tocando.
  * **Modo "Atrás da Porta" (Otimizado para Chat Mono / Valorant):** aplica filtragem acústica de madeira + reflexão curta para enganar colegas de equipe mesmo quando o jogo converte o microfone para mono.
* **Presets Gerados Proceduralmente (Zero Bloat no Git):** na primeira execução, o servidor sintetiza automaticamente 6 arquivos WAV estéreo (`48 kHz / 16-bit PCM`), incluindo:
  * *Toc-Toc 8D (Esquerda → Direita)* com ITD binaural (atraso interaural de ~0.62 ms).
  * *Toc-Toc Porta Realista (Valorant)*.
  * *Ping Alerta Falso (Discord)*, *Suspense Órbita 8D*, *Buzina Clássica* e *Ba-Dum-Tss!*.
* **Voz IA Feminina Gratuita (Edge Neural TTS PT-BR):** 9 vozes neurais naturais (*Francisca*, *Thalita*, *Giovanna*, *Brenda*, *Letícia*, *Elza*, *Manuela*, *Yara*, *Ava*) sem necessidade de chave de API, com ajuste de velocidade, tom (*pitch*), efeito 8D na fala e botão para **salvar qualquer fala como pad permanente**.
* **Hotkeys Globais Seguras para Riot Vanguard (Valorant):** utiliza exclusivamente a API oficial do Windows (`user32.dll` → `RegisterHotKey`), permitindo disparar sons e parar tudo (`Ctrl+Alt+Numpad0`) mesmo com o jogo em tela cheia.
* **Upload Completo + Drag & Drop de Áudios:** modal dedicado com **player de preview antes de salvar**, escolha de nome, categoria, cor, atalho global, volume e efeito 8D — além de arrastar e soltar direto no deck para upload individual ou em lote (`.mp3`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.opus`, `.webm` e `.flac`, com suporte completo a nomes com acentuação UTF-8).

---

## Especificações Técnicas e Arquitetura (Portfólio)

### Stack Tecnológica

| Camada | Tecnologia | Função |
| :--- | :--- | :--- |
| **Runtime & Backend** | Node.js (ESM nativo), Express 5 | Servidor HTTP local (`127.0.0.1:3480`), API REST, stream SSE de hotkeys |
| **Motor DSP / Áudio** | Web Audio API (`48 kHz`, `interactive`) | Mixagem Dual-Bus, `PannerNode` (HRTF), `StereoPannerNode`, `ConvolverNode`, `BiquadFilterNode`, `DynamicsCompressorNode`, `setSinkId()` |
| **Síntese Procedural** | JavaScript puro (`Float32Array` → PCM WAV) | Geração de efeitos WAV 48 kHz 16-bit estéreo com ITD binaural e reflexão de sala |
| **Síntese Neural (TTS)** | `msedge-tts` (Microsoft Edge Neural TTS) | Síntese de voz feminina PT-BR gratuita com controle SSML de *rate* e *pitch* |
| **Hotkeys Globais** | Win32 `RegisterHotKey` (`user32.dll`) + SSE | Captura de atalhos em nível de SO sem hooks invasivos (`WH_KEYBOARD_LL`) |
| **Upload & Persistência** | Multer 2 + Atomic JSON Store | Validação de MIME/extensão, limite de 25 MB, escrita atômica (`.tmp` → `rename`) |
| **Interface** | HTML5, CSS3, ES Modules, HTML5 Canvas | Interface estilo *hardware deck* com medidores VU L/R/Mic e Radar 360° em tempo real |

### Fluxo de Sinal de Áudio (DSP Pipeline)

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

    DRY --> MBUS["Monitor Bus (Sem retorno do Mic)"]
    WET --> MBUS

    VBUS --> VSINK["MediaStreamDest -> setSinkId(VoiceMeeter / VB-Cable)"]
    MBUS --> MSINK["MediaStreamDest -> setSinkId(Fone de Ouvido)"]
    VSINK --> APPS["Discord & Valorant (Microfone Virtual)"]
```

### Estrutura de Diretórios

```text
voxpad-8d/
├── server/
│   ├── index.js                 # Servidor Express, SSE e gerenciamento de ciclo de vida
│   ├── routes/
│   │   ├── sounds.js            # API REST CRUD e upload seguro de áudios
│   │   └── tts.js               # API de síntese de voz IA feminina e persistência em pad
│   └── services/
│       ├── presets.js           # Sintetizador procedural de WAVs estéreo 48kHz (Toc-Toc 8D, etc.)
│       ├── store.js             # Persistência atômica em JSON com proteção contra path traversal
│       ├── tts-service.js       # Integração Microsoft Edge Neural TTS com escape SSML/XML
│       └── hotkeys.js           # Bridge Win32 RegisterHotKey (Vanguard-safe)
├── public/
│   ├── index.html               # Interface principal (Router, Deck, Radar 8D, Estúdio TTS)
│   ├── css/styles.css           # Design system dark broadcast studio
│   └── js/
│       ├── audio-engine.js      # Motor DSP Web Audio Dual-Bus + 8D + Metering L/R
│       ├── radar-canvas.js      # Canvas HiDPI interativo 360° com rastro de movimento
│       └── app.js               # Controlador da interface, SSE, Drag & Drop e preferências
├── data/                        # Arquivos gerados em runtime (ignorados no Git)
├── iniciar.bat                  # Inicializador 1-clique para Windows
├── package.json
└── README.md
```

### Detalhes de Engenharia & Segurança

* **Compatibilidade Anti-Cheat (Riot Vanguard):** diferentemente de soundpads que usam `SetWindowsHookEx(WH_KEYBOARD_LL)` (hooks globais de teclado frequentemente bloqueados ou malvistos por anti-cheats), o VoxPad 8D utiliza exclusivamente `RegisterHotKey` da `user32.dll`, sem interceptação de fluxo de teclas, sem injeção de input e sem acesso à memória de processos.
* **Proteção de Saída (Limiter):** o barramento do microfone virtual passa por um `DynamicsCompressorNode` (`threshold: -3 dB`, `ratio: 8:1`) para evitar saturação digital (*clipping*) nas chamadas.
* **Isolamento de Rede:** o servidor escuta estritamente em `127.0.0.1` (loopback local), sem expor portas para a rede externa.
* **Higiene de Arquivos:** uploads passam por validação de extensão/MIME, limite de 25 MB e exclusões sanitizam o caminho via `path.basename()` restrito ao diretório `data/sounds/`.

---

## Decisões Arquiteturais (Por que NÃO usamos Docker aqui)

Durante o planejamento, avaliamos empacotar a aplicação com Docker para facilitar o transporte entre máquinas. **Decidimos deliberadamente NÃO usar Docker no PC Windows de uso final** por três motivos técnicos concretos:

1. **Isolamento de áudio no WSL2:** o Docker Desktop no Windows roda containers dentro de uma VM Linux (WSL2), que não tem acesso direto aos dispositivos de áudio WASAPI do Windows (`VoiceMeeter`, `VB-Cable`, microfone e headset). Contornar isso exige bridges de PulseAudio via TCP que introduzem latência alta e instabilidade.
2. **Impacto em jogos competitivos:** manter WSL2 + Hyper-V + Docker Desktop ativos em segundo plano consome memória RAM/CPU preciosa enquanto o **Valorant** está rodando.
3. **Portabilidade real no Windows:** como o projeto usa **Node.js puro + Web Audio API nativa do navegador (Chrome/Edge)**, basta clonar o repositório no outro PC e abrir o `iniciar.bat` (zero compilação C++, zero containers, latência de áudio nativa do Windows).

---

## Realidade Técnica: Áudio 8D Estéreo no Discord e no Valorant

Antes de testar os efeitos 8D com amigos, é importante entender uma limitação dos próprios aplicativos de voz:

* **Valorant (Vivox):** o chat de voz do jogo converte toda entrada de microfone para **MONO**. Os efeitos e a voz IA funcionam perfeitamente, mas a separação "só ouvido esquerdo → só ouvido direito" é somada em um canal único pelo jogo. **Solução incluída:** use o preset **Toc-Toc Porta (Valorant)** ou o modo espacial **Porta (Val.)**, que usa filtro acústico abafado + reverb de quarto para soar como uma batida real atrás da porta mesmo em mono.
* **Discord (Entrada de Microfone Padrão):** também faz downmix do microfone para mono e aplica filtros agressivos. Desative os filtros de voz do Discord (veja o tutorial abaixo) para manter qualidade máxima nos sons e na voz IA.
* **Onde o 8D Estéreo Esquerda ↔ Direita funciona 100%:** no monitoramento local, em gravações/lives (OBS), no compartilhamento de áudio de janela do Discord e via Bot de voz dedicado no Discord (previsto no roadmap).

---

## Tutorial Completo de Instalação no PC Gamer (Windows + RTX 3050 8GB)

### Passo 1 — Instalar Pré-requisitos Gratuitos no Windows

1. **Node.js (versão LTS):** baixe e instale em [nodejs.org](https://nodejs.org/).
2. **Roteador de Áudio Virtual (escolha um):**
   * **Se for usar Soundpad + Voz IA TTS + Voz em Tempo Real (RVC):** instale o **VoiceMeeter** (Standard ou Banana, gratuito) em [vb-audio.com/Voicemeeter](https://vb-audio.com/Voicemeeter/) **e** o **VB-Audio Virtual Cable** em [vb-audio.com/Cable](https://vb-audio.com/Cable/). Reinicie o Windows após instalar.
   * **Se for usar apenas o Soundpad + 8D + TTS (sem RVC):** apenas o **VB-Audio Virtual Cable** já basta.

### Passo 2 — Baixar e Executar o VoxPad 8D

1. Baixe este repositório no PC gamer (`git clone https://github.com/Gabriel-Weberson/voxpad.git` ou baixe o ZIP pelo GitHub).
2. Dê duplo clique em **`iniciar.bat`**.
3. Na primeira execução, ele instala as dependências automaticamente e abre `http://localhost:3480` no seu navegador (**recomendado Google Chrome ou Microsoft Edge**, que possuem suporte completo a `setSinkId` para escolher a saída de áudio).
4. Clique em **"Ativar Motor de Áudio"** e permita o acesso ao microfone quando o navegador solicitar.

### Passo 3 — Configurar Voz Feminina em Tempo Real (W-Okada RVC na RTX 3050 8GB)

Para falar no microfone e sair em tempo real com voz feminina de IA gratuitamente:

1. Baixe a versão **portátil para Windows + NVIDIA CUDA** do **W-Okada Voice Changer** (`MMVCServerSIO_win_onnxgpu-cuda`) nas Releases oficiais do projeto no GitHub.
2. Extraia em uma pasta (ex.: `C:\VoiceChanger`) e execute `start_http.bat`.
3. Carregue um modelo `.pth` de voz feminina em português (modelos públicos gratuitos da comunidade RVC).
4. **Configurações recomendadas para a RTX 3050 8GB (baixa latência + sobra GPU para Valorant):**
   * **Device / GPU:** `RTX 3050 (CUDA)`
   * **F0 Detector:** `rmvpe` (melhor qualidade) ou `fcpe` (menor latência)
   * **Chunk:** `192` ou `256` (quanto menor, menor o atraso; aumente se picotar)
   * **Extra:** `8192`
   * **Tune (Pitch):** `+10` a `+12` (para transformar voz masculina em feminina; ajuste fino conforme seu timbre)
   * **Audio Input:** seu microfone físico
   * **Audio Output:** `CABLE Input (VB-Audio Virtual Cable)`

### Passo 4 — Ligar a Cadeia de Áudio (RVC + VoxPad 8D → Discord/Valorant)

```text
[Seu Microfone] ──► [W-Okada RVC] ──► [CABLE Input]
                                            │
[CABLE Output] ──► [VoxPad 8D (Entrada Mic + Passar para Saída)] ──► [VoiceMeeter Input]
                                                                            │
                               [VoiceMeeter Output] ──► Microfone no Discord & Valorant
```

*(Se você NÃO estiver usando o W-Okada no momento, basta selecionar diretamente o seu **Microfone Físico** na Entrada do VoxPad 8D, marcar **"Passar para Saída"** e apontar a Saída para `CABLE Input`, selecionando `CABLE Output` no Discord/Valorant).*

### Passo 5 — Configuração Cirúrgica no Discord

Vá em **Configurações de Usuário → Voz e Vídeo**:
1. **Dispositivo de Entrada:** selecione o microfone virtual (`VoiceMeeter Output` ou `CABLE Output`).
2. **Sensibilidade de Entrada:** desative *Determinar automaticamente* e ajuste a barra manual (ou use *Push-to-Talk*).
3. **OBRIGATÓRIO desativar os filtros abaixo** (senão o Discord corta efeitos sonoros e voz IA achando que são ruído):
   * **Cancelamento de Eco:** `Desligado`
   * **Supressão de Ruído (Krisp / Padrão):** `Nenhum`
   * **Controle Automático de Ganho:** `Desligado`

### Passo 6 — Configuração no Valorant

Vá em **Configurações → Áudio → Chat de Voz**:
1. **Dispositivo de Entrada:** selecione `VoiceMeeter Output` (ou `CABLE Output`).
2. Use o botão **Teste de Microfone** dentro do Valorant enquanto aperta um botão no VoxPad 8D para confirmar o volume ideal.
3. Durante a partida, use os atalhos globais padrão (`Ctrl+Alt+Numpad1` até `Numpad6`, e `Ctrl+Alt+Numpad0` para parar tudo imediatamente).

---

## Como Versionar e Subir para o GitHub

No computador onde o [Git](https://git-scm.com/download/win) estiver instalado, abra o terminal dentro da pasta `voxpad-8d` e execute:

```bash
git init
git branch -M main
git add .
git commit -m "feat: versão inicial do VoxPad (soundpad, áudio espacial 8D e voz IA feminina)"
git remote add origin https://github.com/Gabriel-Weberson/voxpad.git
git push -u origin main
```

Para puxar atualizações futuras no PC gamer da RTX 3050:

```bash
git pull origin main
```

---

## Roadmap Futuro

* [ ] **Empacotamento Desktop (`.exe` portátil com Electron):** rodar em janela dedicada com ícone na bandeja do sistema (*System Tray*), sem depender de aba no navegador.
* [ ] **Módulo Opcional de Bot Discord Estéreo (`@discordjs/voice`):** transmissão Opus `48 kHz` estéreo real direto em canais de voz para 8D verdadeiro esquerda/direita no Discord.
* [ ] **Motor TTS Offline (Piper / Kokoro):** alternativa 100% offline ao Edge TTS para síntese local sem internet.
* [ ] **Integração direta de controle com W-Okada (HTTP API):** botão dentro do próprio VoxPad 8D para alternar modelos RVC e ligar/desligar a voz feminina sem sair da tela principal.

---

## Licença

Distribuído sob a licença **MIT**. Consulte o arquivo [LICENSE](./LICENSE) para mais informações.
