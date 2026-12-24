# VoxPad v3.0 — Soundpad Desktop & Voz IA Feminina Integrada

Aplicativo desktop para Windows (**Electron + Node.js + Web Audio API**), **100% gratuito e open-source**, que reúne em **uma única janela limpa e objetiva** um **Soundpad completo**, **Voz Feminina de IA em tempo real (orquestração GPU RVC/CUDA)**, **instalador 1-clique do cabo virtual VB-Cable** e ferramentas extras organizadas em um **menu hambúrguer (`☰`)** — pronto para **Discord** e **Valorant**.

---

## Sumário

1. [Novidades da Versão 3.0](#novidades-da-versão-30)
2. [Especificações Técnicas e Arquitetura (Portfólio)](#especificações-técnicas-e-arquitetura-portfólio)
3. [Decisões Arquiteturais (Electron, RVC Bridge e VB-Cable)](#decisões-arquiteturais-electron-rvc-bridge-e-vb-cable)
4. [Como Instalar e Usar no PC Gamer (Windows + RTX 3050 8GB)](#como-instalar-e-usar-no-pc-gamer-windows--rtx-3050-8gb)
5. [Como Gerar o Executável (.exe) ou Rodar em Desenvolvimento](#como-gerar-o-executável-exe-ou-rodar-em-desenvolvimento)
6. [Licença](#licença)

---

## Novidades da Versão 3.0

* **Interface Limpa e Objetiva (Zero Poluição Visual):**
  * **Aba `🎵 Soundpad` em tela cheia:** todo o espaço dedicado aos seus botões de som, com `▶ TOCAR` / `■ TOCANDO`, barra de progresso ao vivo, upload de MP3/WAV com preview e controle `Sobrepor: OFF / ON`.
  * **Nova Aba `👩 Voz IA (Ao Vivo)` Integrada:** controle total da sua voz feminina em tempo real (RVC na GPU NVIDIA) direto no VoxPad — escolha do modelo `.pth` em cards visuais, upload de novos modelos `.pth`, slider de Tom (*Pitch*), 3 perfis prontos (*Mais Rápida*, *Equilibrada*, *Máxima Qualidade*) e chave *Ouvir minha voz feminina (Teste)*.
  * **Orquestração Automática em Segundo Plano:** basta apontar 1 única vez a pasta do motor RVC (`MMVCServerSIO.exe`) pelo seletor nativo do Windows — o VoxPad inicia e encerra o motor invisivelmente em segundo plano, sem abrir janelas extras.
  * **Troca Inteligente Sem Voz Duplicada:** na barra fixa do rodapé, ligar **`👩 VOZ IA: ON`** desliga automaticamente o **`🎙️ MIC NORMAL`** (e vice-versa), eliminando o eco/duplicação no Discord e no Valorant.
* **Menu Hambúrguer (`☰`) Organizado:** reúne todas as configurações e ferramentas secundárias em um painel lateral deslizante com 4 seções:
  * **`🎙️ Áudio`:** roteamento de microfone, cabo virtual, fone monitor, retorno da própria voz e **botão 1-clique `⚡ Instalar VB-Cable Automaticamente`**.
  * **`🌀 8D`:** motor espacial HRTF (Órbita 360°, Esq ↔ Dir, Só Esq/Dir, Modo Porta Valorant e Radar 2D).
  * **`💬 Texto`:** gerador gratuito de voz feminina por texto (6 vozes neurais HD PT-BR testadas, com opção de salvar frases como botão no Soundpad).
  * **`⚙️ Sistema`:** atalhos globais (`ON / OFF`), pasta do motor RVC e restauração de presets.

---

## Especificações Técnicas e Arquitetura (Portfólio)

| Camada | Tecnologia | Função |
| :--- | :--- | :--- |
| **Desktop Shell** | Electron 35 + `electron-builder` | Janela nativa Windows, System Tray, diálogo nativo de pastas (`dialog.showOpenDialog`), `backgroundThrottling: false`, atalhos globais `globalShortcut` |
| **Backend & Orquestração** | Node.js (ESM nativo), Express 5 | API REST local (`127.0.0.1`), SSE de atalhos, persistência atômica JSON em `%APPDATA%`, **RVC Bridge** (`MMVCServerSIO` processo + proxy REST) |
| **Driver Virtual 1-Clique** | `vbcable-installer.js` | Baixa em tempo de instalação o pacote oficial mais recente direto de `download.vb-audio.com`, extrai e aciona o instalador oficial com UAC (sem redistribuir binários de terceiros) |
| **Motor DSP / Áudio** | Web Audio API (`48 kHz`, `interactive`) | Roteamento Dual-Bus (`setSinkId`), `DynamicsCompressorNode` (limiter), `PannerNode` (HRTF), `StereoPannerNode`, `ConvolverNode`, corte instantâneo (`stopAll` 0 ms) |
| **Voz IA por Texto (TTS)** | `msedge-tts` | 6 vozes neurais femininas HD testadas (*Thalita HD*, *Francisca*, *Ava HD*, *Emma HD*, *Vivienne HD*, *Seraphina HD*) |
| **Voz IA Tempo Real (RVC)** | Integração `MMVCServerSIO` (CUDA) | Controle de slots `.pth`, `tran` (pitch), `f0Detector` (`rmvpe`/`fcpe`), `serverReadChunkSize`, áudio WASAPI nativo e upload de modelos |

### Fluxo Unificado de Áudio e Orquestração

```mermaid
flowchart LR
    MIC["Microfone USB"] -->|"VOZ IA: ON"| RVC["Motor GPU RVC (oculto em 2º plano, RTX 3050)"]
    MIC -->|"MIC NORMAL: ON"| VP["VoxPad DSP (Soundpad + 8D + TTS)"]
    RVC -->|"Voz Feminina"| CABO["VB-Cable (CABLE Input -> CABLE Output)"]
    VP -->|"Efeitos / Mic Normal"| CABO
    VP -->|"Monitor sem eco"| FONE["Seu Fone USB"]
    CABO --> APPS["Discord & Valorant (Microfone = CABLE Output)"]
```

### Estrutura do Projeto

```text
voxpad/
├── electron/
│   └── main.js                     # Janela desktop, bandeja, seletor de pasta e atalhos nativos
├── server/
│   ├── index.js                    # Servidor Express embarcado, SSE e instalador 1-clique VB-Cable
│   ├── routes/
│   │   ├── sounds.js               # API REST CRUD e upload seguro de áudios (UTF-8)
│   │   ├── tts.js                  # API de síntese de voz feminina por texto
│   │   └── rvc.js                  # API do RVC Bridge (status, pasta, start/stop, ajustes, upload .pth)
│   └── services/
│       ├── rvc-bridge.js           # Orquestrador headless do MMVCServerSIO + cliente HTTP local
│       ├── vbcable-installer.js    # Download oficial e acionamento UAC do VB-Cable
│       ├── presets.js              # Sintetizador procedural WAV 48 kHz (Toc-Toc 8D, Porta, etc.)
│       ├── store.js                # Persistência atômica JSON (pads + configurações + pasta RVC)
│       ├── tts-service.js          # Microsoft Edge Neural TTS (6 vozes HD PT-BR)
│       └── hotkeys.js              # Fallback Win32 RegisterHotKey para modo navegador
├── public/
│   ├── index.html                  # Interface v3.0 (Soundpad limpo, Voz IA Ao Vivo, Menu ☰, Rodapé)
│   ├── css/styles.css              # Design system dark studio responsivo
│   └── js/
│       ├── app.js                  # Controlador principal, RVC live sync, drawer e anti-duplicação
│       ├── audio-engine.js         # Motor Web Audio Dual-Bus + corte 0 ms + retorno de mic
│       └── radar-canvas.js         # Radar interativo 360° (dentro do menu ☰ → 8D)
├── scripts/generate-icon.js        # Gerador dos ícones PNG e ICO multi-resolução
├── build/                          # Ícones do app
├── iniciar.bat                     # Inicializador 1-clique no Windows
└── package.json
```

---

## Decisões Arquiteturais (Electron, RVC Bridge e VB-Cable)

1. **Por que NÃO usamos Docker no Windows:** o Docker Desktop no Windows roda em VM Linux (WSL2), sem acesso nativo aos dispositivos de áudio WASAPI do Windows e consumindo RAM/CPU durante partidas de Valorant.
2. **Por que o motor RVC fica em pasta local selecionada pelo usuário (em vez de subir 3,3 GB no GitHub):** o runtime PyTorch + CUDA + modelos base HuBERT/RMVPE tem mais de 3 GB. Com o **RVC Bridge**, o repositório permanece leve e o usuário aponta a pasta 1 única vez — o VoxPad gerencia todo o ciclo de vida do processo em segundo plano.
3. **Por que o VB-Cable é baixado direto da fonte oficial em 1 clique:** a licença gratuita da VB-Audio proíbe redistribuir o executável dentro de outros pacotes. O botão **`⚡ Instalar VB-Cable Automaticamente`** resolve isso de forma 100% legal, baixando o pacote mais recente direto de `download.vb-audio.com` na hora da instalação.

---

## Como Instalar e Usar no PC Gamer (Windows + RTX 3050 8GB)

### 1. Atualizar ou baixar o VoxPad
```bash
git clone https://github.com/Gabriel-Weberson/voxpad.git
cd voxpad
npm install
npm start
```
*(Se já clonou antes, rode `git pull origin main` e depois `npm start` ou dê duplo clique em **`iniciar.bat`**.)*

### 2. Instalar o Cabo Virtual (1 vez só)
* Abra o menu **`☰` → `🎙️ Áudio`** e clique em **`⚡ Instalar VB-Cable Automaticamente`** (aceite o UAC, clique em *Install Driver* e reinicie o PC).
* Depois de reiniciar, selecione **`★ CABLE Input`** em *Saída p/ Discord & Valorant*.

### 3. Ligar sua Voz Feminina em Tempo Real (1 vez só)
1. Na aba **`👩 Voz IA (Ao Vivo)`**, clique em **`📁 Escolher Pasta do Motor RVC`** e selecione a pasta onde extraiu o W-Okada (`MMVCServerSIO.exe`).
2. Clique em **`⚡ Iniciar Motor em Segundo Plano`** — em alguns segundos seus modelos (`.pth`) aparecem automaticamente na tela.
3. Escolha sua voz, ajuste o **Tom (`+10` a `+12`)** e clique em **`▶ ATIVAR VOZ IA`** (ou use **`👩 VOZ IA: ON/OFF`** direto no rodapé!).

### 4. Configurar Discord e Valorant
* **Discord (`Voz e Vídeo`):** Entrada = **`CABLE Output`** | **Desative** *Krisp / Supressão de Ruído*, *Cancelamento de Eco* e *Controle Automático de Ganho*.
* **Valorant (`Áudio → Chat de Voz`):** Entrada = **`CABLE Output`** | Saída = **seu Fone USB** (nunca coloque `CABLE` na saída!).

---

## Como Gerar o Executável (.exe) ou Rodar em Desenvolvimento

Pré-requisito: [Node.js LTS](https://nodejs.org/) (v18+).

```bash
npm install          # Instalar dependências
npm start            # Abrir aplicativo desktop (Electron)
npm run start:web    # Rodar em modo navegador local (opcional)
npm run build:win    # Gerar dist/VoxPad-3.0.0-Portable.exe
```

---

## Licença

Distribuído sob a licença **MIT**. Consulte [LICENSE](./LICENSE).
