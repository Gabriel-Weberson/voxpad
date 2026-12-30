# Changelog

Todas as mudanças relevantes do **VoxPad** são documentadas neste arquivo seguindo o padrão [Conventional Commits](https://www.conventionalcommits.org/).

## [3.1.1] - 2026-12-30

### Corrigido
* Adiciona `exclusiveMode` à allowlist `ALLOWED_RVC_SETTINGS` em `server/services/rvc-bridge.js`, corrigindo o erro `"Configuração RVC não permitida: exclusiveMode"` ao ativar a Voz IA ou trocar dispositivos WASAPI.
* Restaura o subtítulo padrão do painel da Voz IA assim que o motor entra em estado `MOTOR PRONTO` / `VOZ ATIVA AO VIVO`.

## [3.1.0] - 2026-12-29

### Adicionado
* **Verificador e Atualizador Automático (GitHub):** botão `🔄 Verificar Atualizações` em `☰ → ⚙️ Sistema` que compara com a versão mais atual no GitHub (com fallback livre de rate limit via CDN/redirect) e transforma o botão em `⬇ Atualizar Agora` para baixar e aplicar a nova versão automaticamente.
* **Saída Dedicada de Voz de Teste no TTS:** novo seletor explícito *Saída de Voz de Teste (só no seu fone)* e botões separados **`🎧 Ouvir Teste`** (nunca vaza na call) e **`📢 Falar na Call`**.
* **Diagnóstico do PC & Onboarding Guiado de Voz IA:** detecção automática de GPU (recomendando CUDA vs. DirectML), RAM, presença do Visual C++ Redistributable (x64) e passo a passo de 3 etapas na aba de Voz IA com link oficial de download.
* **Suíte de Testes & CI/CD:** 13 testes automatizados via `node:test` (`npm test`), verificação de sintaxe (`npm run lint:syntax`) e workflows GitHub Actions (`ci.yml` e `release.yml`).

### Segurança
* Token criptográfico por execução (`X-VoxPad-Token`) com comparação `timingSafeEqual` em todas as rotas `/api` e `/media`, cabeçalhos CSP/`X-Frame-Options: DENY`/`nosniff` e bloqueio de DNS rebinding (`Host`) e CSRF (`Origin`/`Sec-Fetch-Site`).
* Electron endurecido com `sandbox: true`, porta efêmera (`port: 0`) com persistência server-side de preferências (`uiPrefs`), bloqueio de navegação externa e permissões restritas exclusivamente a áudio.
* Validação de assinatura Authenticode e proteção anti Zip-Slip no instalador 1-clique do VB-Cable; rejeição de caminhos UNC/rede no RVC Bridge, passagem de parâmetros PowerShell via variáveis de ambiente e allowlist de configurações e atalhos globais.

## [3.0.0] - 2026-12-27

### Adicionado
* **Voz IA em Tempo Real (RVC & Beatrice-JVS):** integração completa com `MMVCServerSIO` via `RVC Bridge`, seletor dinâmico de GPU/CPU (NVIDIA CUDA, AMD/Intel DirectML e CPU), importação de modelos externos (`.pth`), renomear/excluir modelos, Noise Gate, ganho de entrada/saída e seletor de locutor/tom para Beatrice-JVS.
* **Soundpad 8D & Edição Avançada:** criação/exclusão de categorias personalizadas, busca instantânea, recortador visual de onda (*Waveform Trimmer*) na criação e na edição de áudios salvos, controle **Ouvir Efeitos: OFF/ON** (padrão OFF) e bypass seco 100% original no modo Normal.
* **Atalhos Globais Customizáveis:** gravador de teclas (clique e pressione) em todos os campos de atalho e atalhos globais configuráveis para *Parar Tudo*, *Ligar/Desligar Voz IA* e *Ligar/Desligar Microfone Normal*.
* **TTS Neural HD PT-BR:** escolha de nome do botão e categoria ao salvar frases geradas no Soundpad.
* **Sistema, Bandeja & Backup:** opções de *Iniciar com o Windows*, *Iniciar minimizado na bandeja*, *Minimizar ao fechar no X*, *Abrir Pasta de Dados* e *Exportar/Importar Backup (`.json`)*.
* **Instalador 1-Clique do VB-Cable:** download oficial direto de `vb-audio.com` com extração e elevação UAC automática.

### Corrigido
* Migração do motor de áudio para **Dual-AudioContext nativo (`setSinkId`)**, eliminando drift/reverb WSOLA de `MediaStreamAudioDestinationNode`.
* Autocura de arquivos `pretrain/rmvpe.pt` truncados (fallback automático para `rmvpe_onnx`/`fcpe`), sincronização automática WASAPI 48 kHz e recuperação de pino ocupado do VB-Cable (`-9996`).
* Correção do seletor de fone de teste na Voz IA (não é mais sobrescrito pelo polling de 5 segundos), prevenção de loop de `CABLE Output` no microfone normal e encerramento instantâneo do terminal no `iniciar.bat`.
