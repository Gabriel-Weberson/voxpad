# VoxPad v3.0 — Soundpad Desktop 8D & Voz IA em Tempo Real

Aplicativo desktop para Windows (**Electron + Node.js + Web Audio API**), **100% gratuito e open-source**, que reúne em **uma única janela limpa e objetiva** um **Soundpad completo**, **Voz IA em tempo real (RVC / Beatrice com aceleração GPU ou CPU)**, **instalador 1-clique do cabo virtual VB-Cable** e ferramentas extras organizadas em um **menu hambúrguer (`☰`)** — pronto para **Discord, jogos e OBS**.

---

## Sumário

1. [Novidades da Versão 3.0](#novidades-da-versão-30)
2. [Especificações Técnicas e Arquitetura](#especificações-técnicas-e-arquitetura)
3. [Decisões Arquiteturais (Electron, RVC Bridge e VB-Cable)](#decisões-arquiteturais-electron-rvc-bridge-e-vb-cable)
4. [Como Instalar e Usar no Windows (NVIDIA CUDA, AMD/Intel DirectML ou CPU)](#como-instalar-e-usar-no-windows-nvidia-cuda-amdintel-directml-ou-cpu)
5. [Como Gerar o Executável (.exe) ou Rodar em Desenvolvimento](#como-gerar-o-executável-exe-ou-rodar-em-desenvolvimento)
6. [Licença](#licença)

---

## Novidades da Versão 3.0

* **Interface Limpa e Objetiva:**
  * **Aba `🎵 Soundpad` em tela cheia:** todo o espaço dedicado aos seus botões de som, com categorias personalizadas (`+ Nova Categoria`), `▶ TOCAR` / `■ TOCANDO`, barra de progresso ao vivo, upload de MP3/WAV com recortador visual de onda, opção **Ouvir Efeitos: OFF / ON** (padrão OFF para não atrapalhar no fone) e **Sobrepor: OFF / ON**.
  * **Aba `✨ Voz IA (Ao Vivo)` Integrada:** controle total da conversão de voz em tempo real (RVC e Beatrice-JVS na GPU ou CPU) direto no VoxPad — escolha do modelo em cards visuais, upload de modelos `.pth`, seletor dinâmico de **GPU / CPU**, slider de Tom (*Pitch* de `-12` a `+20` para RVC e seletor de locutor/tom para Beatrice), 3 perfis prontos (*Mais Rápida*, *Equilibrada*, *Máxima*) e chave *Ouvir minha voz convertida (Teste)*.
  * **Orquestração Automática em Segundo Plano:** basta apontar 1 única vez a pasta do motor W-Okada (`MMVCServerSIO.exe`) pelo seletor nativo do Windows — o VoxPad inicia e encerra o motor invisivelmente em segundo plano, com autocura de configurações e recuperação automática de pino do VB-Cable.
  * **Troca Inteligente Sem Voz Duplicada:** na barra fixa do rodapé, ligar **`✨ VOZ IA: ON`** desliga automaticamente o **`🎙️ MIC NORMAL`** (e vice-versa), eliminando eco e duplicação em calls e jogos.
* **Menu Hambúrguer (`☰`) Organizado:** reúne configurações e ferramentas extras em 4 seções:
  * **`🎙️ Áudio`:** roteamento de microfone (filtrando cabos virtuais contra loop), cabo virtual, monitor local, retorno da própria voz e **botão 1-clique `⚡ Instalar VB-Cable Automaticamente`**.
  * **`🌀 8D`:** motor espacial HRTF (Órbita 360°, Esq ↔ Dir, Só Esq/Dir, Atrás da Porta e Radar 2D) com bypass 100% original no modo Normal.
  * **`💬 Texto`:** gerador gratuito de voz IA por texto (6 vozes neurais HD PT-BR, com opção de salvar frases como botão no Soundpad).
  * **`⚙️ Sistema`:** atalhos globais (`ON / OFF`), pasta do motor RVC e restauração de presets.

---

## Especificações Técnicas e Arquitetura

| Camada | Tecnologia | Função |
| :--- | :--- | :--- |
| **Desktop Shell** | Electron 35 + `electron-builder` | Janela nativa Windows, System Tray, diálogo nativo de pastas (`dialog.showOpenDialog`), `backgroundThrottling: false`, atalhos globais `globalShortcut` |
| **Backend & Orquestração** | Node.js (ESM nativo), Express 5 | API REST local (`127.0.0.1`), SSE de atalhos, persistência atômica JSON em `%APPDATA%`, **RVC Bridge** (`MMVCServerSIO` processo + proxy REST + autocura) |
| **Driver Virtual 1-Clique** | `vbcable-installer.js` | Baixa em tempo de instalação o pacote oficial mais recente direto de `download.vb-audio.com`, extrai e aciona o instalador oficial com UAC |
| **Motor DSP / Áudio** | Web Audio API Dual-AudioContext (`48 kHz`) | Dois `AudioContext` nativos com `AudioContext.setSinkId()` (zero drift de MediaStream/WSOLA), bypass seco no modo Normal, `DynamicsCompressorNode`, `PannerNode` (HRTF), `ConvolverNode` e corte instantâneo (`stopAll` 0 ms) |
| **Voz IA por Texto (TTS)** | `msedge-tts` | 6 vozes neurais HD PT-BR (*Thalita HD*, *Francisca*, *Ava HD*, *Emma HD*, *Vivienne HD*, *Seraphina HD*) |
| **Voz IA Tempo Real** | Integração `MMVCServerSIO` (CUDA / DirectML / CPU) | Controle de modelos RVC (`.pth`/`.onnx`) e Beatrice (`dstId`), `tran`, `f0Detector` (`rmvpe_onnx`/`fcpe`), seleção dinâmica de GPU/CPU, WASAPI 48 kHz automático e upload de modelos |

### Fluxo Unificado de Áudio e Orquestração

```mermaid
flowchart LR
    MIC["Seu Microfone"] -->|"VOZ IA: ON"| RVC["Motor Voz IA (GPU/CPU em 2º plano)"]
    MIC -->|"MIC NORMAL: ON"| VP["VoxPad DSP (Soundpad + 8D + TTS)"]
    RVC -->|"Voz Convertida"| CABO["VB-Cable (CABLE Input -> CABLE Output)"]
    VP -->|"Efeitos / Mic Normal"| CABO
    VP -->|"Ouvir Efeitos (opcional)"| FONE["Seu Fone / Alto-falante"]
    CABO --> APPS["Discord, Jogos & OBS (Entrada = CABLE Output)"]
```

---

## Decisões Arquiteturais (Electron, RVC Bridge e VB-Cable)

1. **Por que NÃO usamos Docker no Windows:** o Docker Desktop no Windows roda em VM Linux (WSL2), sem acesso nativo aos dispositivos de áudio WASAPI do Windows e consumindo RAM/CPU extra durante jogos.
2. **Por que o motor RVC fica em pasta local selecionada pelo usuário:** o runtime PyTorch + CUDA/DirectML + modelos base HuBERT/RMVPE tem mais de 3 GB. Com o **RVC Bridge**, o repositório permanece leve e compatível com qualquer placa (NVIDIA CUDA, AMD/Intel DirectML ou CPU) — o usuário aponta a pasta 1 única vez e o VoxPad gerencia o ciclo de vida automaticamente.
3. **Por que o VB-Cable é baixado direto da fonte oficial em 1 clique:** a licença gratuita da VB-Audio proíbe redistribuir o executável dentro de outros pacotes. O botão **`⚡ Instalar VB-Cable Automaticamente`** baixa o pacote oficial direto de `download.vb-audio.com` na hora da instalação.

---

## Como Instalar e Usar no Windows (NVIDIA CUDA, AMD/Intel DirectML ou CPU)

### 1. Baixar e iniciar o VoxPad
```bash
git clone https://github.com/Gabriel-Weberson/voxpad.git
cd voxpad
npm install
npm start
```
*(No Windows, você também pode abrir dando duplo clique em **`iniciar.bat`**.)*

### 2. Instalar o Cabo Virtual (1 vez só)
* Abra o menu **`☰` → `🎙️ Áudio`** e clique em **`⚡ Instalar VB-Cable Automaticamente`** (aceite o UAC, clique em *Install Driver* e reinicie o PC).
* Depois de reiniciar, selecione **`★ CABLE Input`** em *Saída p/ Calls & Jogos*.

### 3. Conectar o Motor de Voz IA em Tempo Real (1 vez só)
1. Baixe e extraia o **W-Okada Voice Changer** compatível com sua placa (versão **CUDA** para GPUs NVIDIA ou **DirectML** para AMD/Intel).
2. Na aba **`✨ Voz IA (Ao Vivo)`**, clique em **`📁 Escolher Pasta do Motor RVC`** e selecione a pasta onde está o `MMVCServerSIO.exe`.
3. Clique em **`⚡ Iniciar Motor em Segundo Plano`** — seus modelos e sua GPU/CPU aparecem automaticamente na tela.
4. Escolha o modelo, ajuste o **Tom (Pitch)** (ou o locutor no caso do Beatrice) e clique em **`▶ ATIVAR VOZ IA`**.

### 4. Configurar Discord, Jogos e OBS
* **Discord (`Voz e Vídeo`):** Entrada = **`CABLE Output`** | **Desative** *Krisp / Supressão de Ruído*, *Cancelamento de Eco* e *Controle Automático de Ganho*.
* **Jogos / OBS:** Microfone/Entrada = **`CABLE Output`** | Saída = **seu Fone / Alto-falante** (nunca coloque `CABLE` na saída!).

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
