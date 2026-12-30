# VoxPad v3.1 — Soundpad Desktop 8D & Voz IA em Tempo Real

![Versão](https://img.shields.io/badge/vers%C3%A3o-3.1.1-8b5cf6?style=flat-square)
![Plataforma](https://img.shields.io/badge/plataforma-Windows%2010%20%2F%2011%20(x64)-0ea5e9?style=flat-square)
![Electron](https://img.shields.io/badge/Electron-35-47848f?style=flat-square&logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![Web Audio API](https://img.shields.io/badge/DSP-Web%20Audio%20API%20(48%20kHz)-ec4899?style=flat-square)

Aplicativo desktop para Windows (**Electron + Node.js + Web Audio API**) que reúne em **uma única janela limpa e objetiva** um **Soundpad completo com áudio espacial 8D**, **Voz IA em tempo real (RVC / Beatrice com aceleração GPU ou CPU)**, **gerador de voz por texto (TTS HD)** e **instalador 1-clique do cabo virtual VB-Cable** — pronto para **Discord, jogos e OBS**.

---

## Sumário

1. [Principais Recursos](#principais-recursos)
2. [Requisitos Mínimos e Recomendados](#requisitos-mínimos-e-recomendados)
3. [O Que Já Vem Integrado vs. O Que Baixar por Fora](#o-que-já-vem-integrado-vs-o-que-baixar-por-fora)
4. [Passo a Passo de Instalação e Uso](#passo-a-passo-de-instalação-e-uso)
5. [Importando Suas Próprias Vozes de IA & Dica de Tom (Pitch)](#importando-suas-próprias-vozes-de-ia--dica-de-tom-pitch)
6. [Stack Tecnológica & Arquitetura](#stack-tecnológica--arquitetura)
7. [Desafios de Engenharia Resolvidos](#desafios-de-engenharia-resolvidos)
8. [Solução de Problemas Frequentes](#solução-de-problemas-frequentes)
9. [Desenvolvimento e Geração do Executável (.exe)](#desenvolvimento-e-geração-do-executável-exe)
10. [Autoria e Licença](#autoria-e-licença)

---

## Principais Recursos

### 🎵 Soundpad & Motor Espacial 8D
* **Grade limpa em tela cheia** com **busca instantânea**, criação/exclusão de **categorias personalizadas** (`+ Nova Categoria`), barra de progresso ao vivo e botão **Parar** contextual.
* **Upload e edição completos:** suporte a MP3, WAV, OGG, M4A, AAC, OPUS, WEBM e FLAC com **recortador visual de forma de onda (Waveform Trimmer)** tanto ao adicionar quanto ao **editar áudios já salvos**.
* **Áudio 100% original no modo Normal:** bypass seco direto sem reverberação ou coloração artificial; nos modos espaciais, ativa HRTF 3D (*Órbita 360°*, *Esq ↔ Dir*, *Só Esquerda/Direita*, *Atrás da Porta* e **Radar 2D interativo**).
* **Controle inteligente de retorno:** opção **Ouvir Efeitos: OFF / ON** (padrão `OFF` para não atrapalhar no fone durante partidas) e **Sobrepor: OFF / ON**.

### ✨ Voz IA em Tempo Real (RVC & Beatrice)
* **Compatível com qualquer hardware:** seletor dinâmico de **GPU NVIDIA (CUDA)**, **AMD/Intel (DirectML)** ou **CPU**, sem travar em nenhuma placa específica.
* **Troca inteligente sem voz duplicada:** no rodapé fixo, ligar **`✨ VOZ IA: ON`** desliga automaticamente o **`🎙️ MIC NORMAL`** (e vice-versa), eliminando eco e voz dobrada em calls e jogos.
* **Controles completos de estúdio:**
  * **Tom da Voz (Pitch)** em semitons (`-12` a `+20`) para modelos RVC + controle dedicado de **Locutor e Tom** para **Beatrice-JVS**;
  * **3 perfis de latência/qualidade** (*Mais Rápida*, *Equilibrada*, *Máxima*);
  * **Filtro de Ruído (Noise Gate)**, **Ganho do Microfone IA** e **Volume da Voz IA**;
  * **Teste local no fone** (*Ouvir minha voz convertida*) com seletor de fone independente e persistente;
  * **Importar, renomear e excluir modelos** diretamente pela interface.
* **Orquestração segura em segundo plano:** o motor de Voz IA **nunca inicia sozinho** ao abrir o app (economizando GPU/RAM quando você só quer o Soundpad) e só sobe quando você clicar em iniciar.

### ⌨️ Atalhos Globais, TTS & Sistema (`☰`)
* **Gravador de atalhos:** basta clicar no campo e pressionar a tecla ou combinação desejada — funciona mesmo com jogos em tela cheia.
* **Atalhos globais customizáveis** para cada som e para ações de controle (**Parar Tudo**, **Ligar/Desligar Voz IA** e **Ligar/Desligar Mic Normal**).
* **💬 Texto → Voz (TTS):** 6 vozes neurais HD PT-BR gratuitas com **saída dedicada de voz de teste** (*Ouvir Teste* só no seu fone vs. *Falar na Call*) e escolha de **nome do botão** e **categoria** para salvar frases direto no Soundpad.
* **⚙️ Sistema, Diagnóstico, Segurança & Atualizações:** *Diagnóstico automático do PC* (GPU/CUDA vs. DirectML e Visual C++), **verificador e atualizador automático pelo GitHub**, *Iniciar com o Windows*, *Iniciar minimizado na bandeja*, *Minimizar ao fechar no X*, *Abrir Pasta de Dados*, **Backup/Restore (`.json`)** e endurecimento completo de segurança (token criptográfico por sessão, CSP, sandbox Electron, verificação Authenticode + anti Zip-Slip no VB-Cable).

---

## Requisitos Mínimos e Recomendados

O VoxPad foi projetado para funcionar bem em **dois perfis de uso** — você **não** precisa de placa de vídeo dedicada se quiser usar apenas o Soundpad, efeitos 8D e TTS.

### Perfil A — Soundpad + Áudio 8D + TTS *(sem Voz IA ao vivo)*

| Componente | Mínimo | Recomendado |
| :--- | :--- | :--- |
| **Sistema Operacional** | Windows 10 (64-bit) | Windows 10 / 11 (64-bit) |
| **Processador (CPU)** | Dual-Core 2.0 GHz+ (Intel i3 / Ryzen 3) | Quad-Core 2.5 GHz+ |
| **Memória RAM** | 4 GB | 8 GB |
| **Placa de Vídeo (GPU)** | Integrada (qualquer) | Integrada ou dedicada |
| **Armazenamento** | 300 MB livres | 1 GB livre (+ espaço dos seus áudios) |

### Perfil B — Com Voz IA em Tempo Real *(RVC / Beatrice)*

| Componente | Mínimo | Recomendado |
| :--- | :--- | :--- |
| **Sistema Operacional** | Windows 10 (64-bit) + Visual C++ 2015–2022 (x64) | Windows 10 / 11 (64-bit) atualizado |
| **Processador (CPU)** | Quad-Core 3.0 GHz+ (Intel i5 / Ryzen 5) | 6+ núcleos (i5 10ª+ / Ryzen 5 3600+) |
| **Memória RAM** | 8 GB | **16 GB** (ideal para jogar + Voz IA juntos) |
| **GPU NVIDIA (CUDA)** | GTX 1650 / RTX 2060 (4 GB+ VRAM) | RTX 3050 / RTX 3060+ (**6–8 GB+ VRAM**) |
| **GPU AMD / Intel (DirectML)** | RX 5600 / Intel Arc (4 GB+ VRAM) | RX 6600+ (8 GB VRAM) |
| **Sem GPU (CPU apenas)** | Suportado em modelos leves (*Beatrice* / ONNX), com maior latência | — |
| **Armazenamento** | 8 GB livres (SSD recomendado) | 12 GB+ em SSD |

---

## O Que Já Vem Integrado vs. O Que Baixar por Fora

Para manter o VoxPad leve, legalmente regular e compatível com qualquer placa de vídeo, separamos claramente o que já vem pronto e o que é baixado sob demanda:

| Item | Obrigatório? | Já vem no app? | Onde baixar / Como instalar | Por quê? |
| :--- | :--- | :--- | :--- | :--- |
| **VoxPad Desktop** | Sim | ✅ Sim | Executável `.exe` (Releases) ou via código-fonte | Interface, Soundpad, DSP 8D, Hotkeys, TTS e RVC Bridge |
| **Node.js 18+ LTS** | Só em modo código-fonte | ❌ Apenas dev | [nodejs.org](https://nodejs.org/) | Não é necessário se usar o `VoxPad-Portable.exe` |
| **VB-Audio Virtual Cable** | **Sim** (p/ Discord, jogos e OBS) | ⚡ **Instalador 1-clique embutido** | Menu `☰ → 🎙️ Áudio → Instalar VB-Cable Automaticamente` (ou [vb-audio.com/Cable](https://vb-audio.com/Cable/)) | A licença gratuita da VB-Audio proíbe redistribuir o driver dentro de outros instaladores; o VoxPad baixa direto da fonte oficial na hora |
| **W-Okada Voice Changer (`MMVCServerSIO`)** | **Opcional** (só para Voz IA ao vivo) | ❌ Externo | [GitHub / HuggingFace W-Okada](https://github.com/w-okada/voice-changer) (versão **CUDA** p/ NVIDIA ou **DirectML** p/ AMD/Intel) | O runtime PyTorch + CUDA/DirectML + modelos base ultrapassa 3–6 GB |
| **Visual C++ Redistributable (x64)** | Só para Voz IA (se faltar no Windows) | ❌ Sistema | [Microsoft VC++ 2015–2022 x64](https://aka.ms/vs/17/release/vc_redist.x64.exe) | Dependência nativa do PyTorch / ONNX Runtime no Windows |
| **Modelos de Voz (`.pth`)** | Opcional | ⚠️ Vem com modelos padrão do motor | Qualquer repositório da comunidade (ver seção abaixo) | Você pode importar qualquer voz RVC que quiser |

---

## Passo a Passo de Instalação e Uso

### Passo 1 — Abrir o VoxPad
* **Via executável portátil (mais fácil):** baixe `VoxPad-3.1.1-Portable.exe` na aba **Releases** e execute diretamente (não precisa instalar Node.js).
* **Via código-fonte (desenvolvedores):** instale o [Node.js 18+ LTS](https://nodejs.org/) e execute:
  ```bash
  git clone https://github.com/Gabriel-Weberson/voxpad.git
  cd voxpad
  npm install
  npm start
  ```
  *(No Windows, após a primeira instalação, você também pode abrir dando duplo clique em **`iniciar.bat`** — o terminal fecha automaticamente e mantém apenas o VoxPad aberto.)*

### Passo 2 — Instalar o Cabo Virtual (apenas 1 vez)
1. No VoxPad, clique no menu **`☰`** (canto superior esquerdo) → aba **`🎙️ Áudio`**.
2. Clique em **`⚡ Instalar VB-Cable Automaticamente`**, aceite a permissão de administrador (UAC) e clique em **Install Driver**.
3. **Reinicie o computador** (obrigatório para o Windows registrar o dispositivo virtual).
4. Ao voltar, abra `☰ → 🎙️ Áudio` e confirme que **`★ CABLE Input (VB-Audio Virtual Cable)`** está selecionado em *Saída p/ Calls & Jogos*. Clique em **Testar Som na Saída** para validar.

### Passo 3 — Configurar Discord, Jogos e OBS
* **Discord (`Configurações → Voz e Vídeo`):**
  * **Dispositivo de Entrada:** `CABLE Output (VB-Audio Virtual Cable)`
  * **Dispositivo de Saída:** seu Fone / Headset *(nunca coloque `CABLE` na saída!)*
  * **Desative:** *Supressão de Ruído (Krisp)*, *Cancelamento de Eco* e *Controle Automático de Ganho* (esses filtros cortam efeitos musicais e distorcem o áudio 8D).
* **Jogos & OBS:** selecione **`CABLE Output`** como microfone de entrada e mantenha seu fone normal como saída de áudio.

### Passo 4 — Conectar o Motor de Voz IA em Tempo Real *(opcional)*
1. Baixe e extraia o **W-Okada Voice Changer** correspondente à sua placa (**CUDA** para NVIDIA ou **DirectML** para AMD/Intel) em uma pasta simples, sem acentos (ex.: `C:\VoiceChanger` ou `C:\MMVCServerSIO`).
2. No VoxPad, abra a aba **`✨ Voz IA (Ao Vivo)`** e clique em **`📁 Escolher Pasta do Motor RVC`**, apontando a pasta onde está o arquivo `MMVCServerSIO.exe`.
3. Clique em **`⚡ Iniciar Motor em Segundo Plano`** e aguarde o carregamento (na 1ª vez o motor pode baixar modelos base automaticamente).
4. Selecione sua **GPU/CPU**, seu **Microfone**, seu **Fone de Teste** e **`★ CABLE Input`** na saída.
5. Escolha um modelo de voz, ajuste o tom, teste com **Ouvir minha voz convertida (Teste)** e, quando ficar pronto, desligue o teste e clique em **`▶ ATIVAR VOZ IA`**.

---

## Importando Suas Próprias Vozes de IA & Dica de Tom (Pitch)

Você **não fica preso** aos modelos que vêm no motor: o VoxPad permite **baixar qualquer modelo de voz de IA compatível com RVC (`.pth`) de fontes externas** e importá-lo diretamente pela interface.

### Como baixar e importar novas vozes
1. Baixe o modelo de voz desejado em sites/comunidades de modelos RVC (por exemplo, **HuggingFace**, **Weights.gg**, **Voice-Models** ou servidores da comunidade — você precisará do arquivo **`.pth`**; o arquivo `.index` é opcional).
2. No VoxPad, abra a aba **`✨ Voz IA (Ao Vivo)`** (com o motor ligado).
3. Clique no botão **`+ Adicionar Modelo (.pth)`** no topo da lista de modelos.
4. Selecione o arquivo **`.pth`** baixado *(recomendamos deixar o `.index` vazio caso queira máxima estabilidade e menor latência)* e clique em **Enviar Modelo**.
5. O modelo aparecerá automaticamente em um slot disponível — você pode clicar no ícone **`⚙`** do card para **renomear** ou **excluir** o modelo a qualquer momento.

> [!TIP]
> **Mini Lembrete de Tom (Pitch em Semitons — Modelos RVC):**
> Na música e na conversão vocal (RVC), **1 oitava equivale a 12 semitons**. Como a frequência média de uma voz masculina (~115–125 Hz) é cerca de metade da frequência média de uma voz feminina (~200–225 Hz), use esta referência rápida:
> * **Voz masculina → voz feminina:** geralmente fica mais natural entre **`+10` e `+12` semitons** (`+8` a `+10` se sua voz já for média/suave; `+12` a `+14` para timbres mais agudos/anime).
> * **Voz feminina → voz masculina:** geralmente entre **`-10` e `-12` semitons**.
> * **Mesmo gênero (masculina → masculina ou feminina → feminina):** mantenha perto de **`0` semitons** (ajuste fino entre `-2` e `+2`).
> * **Nota sobre Beatrice-JVS:** o modelo Beatrice não usa slider livre de semitons — o VoxPad exibe automaticamente o seletor próprio de **Locutor + Variação de Tom (`-2` a `+2`)** quando esse modelo está selecionado.

---

## Stack Tecnológica & Arquitetura

| Camada | Tecnologias | Responsabilidade |
| :--- | :--- | :--- |
| **Desktop Shell** | Electron 35 (Chromium 134), `electron-builder` (Portable x64) | Janela nativa Windows, System Tray, `globalShortcut`, `dialog.showOpenDialog`, `app.setLoginItemSettings`, `backgroundThrottling: false` |
| **Backend Local** | Node.js 18+ (ESM nativo), Express 5, Multer 2, SSE | API REST local (`127.0.0.1`), broadcast de atalhos via Server-Sent Events, upload de áudio/modelos, persistência atômica JSON (`%APPDATA%\voxpad\voxpad-data`), Backup/Restore |
| **Motor de Áudio (DSP)** | Web Audio API Dual-AudioContext (`48 kHz`), HTML5 Canvas 2D | Dois `AudioContext` independentes com `setSinkId()` (cabo virtual + monitor), bypass seco no modo Normal, `PannerNode` (HRTF), `ConvolverNode`, `DynamicsCompressorNode`, Waveform Trimmer e Radar 8D |
| **Orquestração IA** | `rvc-bridge.js` + W-Okada `MMVCServerSIO` (CUDA / DirectML / CPU) | Ciclo de vida do processo em 2º plano, fila mutex serializada, autocura de `rmvpe.pt`, sync WASAPI 48 kHz, fallback automático `CABLE Input` ↔ `CABLE In 16ch`, suporte a RVC e Beatrice |
| **TTS Neural** | `msedge-tts` | Síntese gratuita de 6 vozes neurais HD PT-BR com cache local e conversão em botão do Soundpad |
| **Integração Windows** | PowerShell + UAC (`vbcable-installer.js`) + Win32 `user32.dll` (`hotkeys.js`) | Download e instalação 1-clique do VB-Cable oficial; fallback de atalhos globais fora do Electron |

```mermaid
flowchart LR
    MIC["Seu Microfone"] -->|"VOZ IA: ON"| RVC["Motor Voz IA (GPU/CPU em 2º plano)"]
    MIC -->|"MIC NORMAL: ON"| VP["VoxPad DSP (Soundpad + 8D + TTS)"]
    RVC -->|"Voz Convertida"| CABO["VB-Cable (CABLE Input -> CABLE Output)"]
    VP -->|"Efeitos / Mic Normal"| CABO
    VP -->|"Ouvir Efeitos (opcional)"| FONE["Seu Fone / Alto-falante"]
    RVC -->|"Teste de Voz (opcional)"| FONE
    CABO --> APPS["Discord, Jogos & OBS (Entrada = CABLE Output)"]
```

---

## Desafios de Engenharia Resolvidos

Durante o desenvolvimento do VoxPad v3.0, diversos problemas reais de áudio em tempo real no Windows foram diagnosticados e solucionados em arquitetura:

1. **Eliminação de lentidão/reverb progressivo (WSOLA drift no Chromium):** o roteamento tradicional via `MediaStreamAudioDestinationNode` → `<audio>` apresentava desvio de clock após alguns segundos. A solução foi migrar para **Dual-AudioContext nativo (48 kHz)** usando `AudioContext.prototype.setSinkId()`, garantindo áudio limpo e sem drift.
2. **Prevenção de deadlock de pipes e travamento de modelos no Windows:** processos filhos de `MMVCServerSIO.exe` herdavam handles de `stdout` bloqueando o boot; arquivos `pretrain/rmvpe.pt` truncados causavam respostas HTTP 200 `null`. Implementamos spawn desacoplado com arquivo PID, logs não-bloqueantes e validação binária de EOCD ZIP com fallback automático para `rmvpe_onnx`/`fcpe`.
3. **Recuperação automática de conflito WASAPI / VB-Cable (`-9997` e `-9996`):** sincronização automática da taxa de amostragem (`default_samplerate`) de cada dispositivo WASAPI + fila mutex serializada (`_enqueue`) + recuperação automática quando o Windows trava o pino `CABLE Input` / `CABLE In 16ch`.
4. **Proteção anti-loop de microfone:** filtragem automática de cabos virtuais no seletor de microfone e exclusão mútua entre `VOZ IA` e `MIC NORMAL` para impedir eco e realimentação.

---

## Solução de Problemas Frequentes

* **Não sai som no Discord ou no jogo:** confirme que a entrada do Discord/jogo está em **`CABLE Output`** e que no VoxPad (`☰ → 🎙️ Áudio`) a saída está em **`CABLE Input`**. No Discord, desative *Krisp / Supressão de Ruído*.
* **O som do Soundpad está tocando no jogo mas não ouço no meu fone:** isso é intencional (o padrão é **Ouvir Efeitos: OFF**). Clique em `🔇 OUVIR EFEITOS: OFF` no rodapé ou na barra do Soundpad para ativar o retorno no fone.
* **Erro de microfone negado no Windows:** vá em *Configurações do Windows → Privacidade e Segurança → Microfone* e habilite *"Permitir que aplicativos da área de trabalho acessem o microfone"*.
* **Motor de Voz IA não abre em outro PC:** verifique se o **Visual C++ Redistributable 2015–2022 (x64)** está instalado e se você baixou a versão correta do W-Okada (**CUDA** para NVIDIA; **DirectML** para AMD/Intel).
* **Minha voz ficou muito grave/aguda na Voz IA:** ajuste o slider **Tom da Voz (Pitch)** — para voz masculina → feminina, comece em **`+10`** ou **`+12`** semitons.

---

## Desenvolvimento e Geração do Executável (.exe)

Pré-requisito: [Node.js LTS](https://nodejs.org/) (v18+).

```bash
npm install          # Instala dependências
npm start            # Inicia o aplicativo desktop (Electron)
npm run start:web    # Inicia apenas o servidor web local (http://localhost:3480)
npm run dev          # Modo desenvolvimento do servidor com auto-reload
npm run build:win    # Gera o executável portátil em dist/VoxPad-3.1.1-Portable.exe
```

Consulte o histórico detalhado de mudanças em [CHANGELOG.md](./CHANGELOG.md).

---

## Autoria e Licença

Desenvolvido por **Gabriel Weberson** — [Arqué Tech Solutions](https://instagram.com/arque.tech).

Distribuído sob a licença **MIT** — consulte [LICENSE](./LICENSE).
