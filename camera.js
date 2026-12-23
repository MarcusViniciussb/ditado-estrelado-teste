// Camera e rastreamento da mao no navegador (MediaPipe Hand Landmarker, o mesmo
// modelo e a mesma versao usados no jogo). Nenhuma imagem sai do aparelho.
import { FilesetResolver, HandLandmarker }
  from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs";

const WASM   = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm";
const MODELO = "dados/hand_landmarker.task";
const OSSOS  = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];

// Valores de Assets/ControladorCamera.cs
const PARA_ACHAR = 0.6, PARA_MANTER = 0.45, TOLERANCIA = 250;
const JANELA = 1400, RASTRO = 5000, ESQUECER_APOS = 1000, PASSO_DA_JANELA = 1000 / 15;

// O detector de palma encolhe a imagem que recebe, e num quadro largo inteiro a
// mao chegaria la pequena demais. Por isso ele recebe uma JANELA 4:3 do quadro,
// que desliza junto com a mao ate as bordas, como no jogo. Celular em pe: o
// quadro ja e estreito e a janela e ele todo.
export class Camera {
  constructor(tela) {
    this.tela = tela;
    this.recorte = document.createElement("canvas");   // o que o MediaPipe ve
    this.esquerda = null;        // inicio da janela que segue a mao, em pixels
    this.vez = 0;
    this.carimbo = 0;
    this.video = Object.assign(document.createElement("video"), { muted: true, playsInline: true });
    this.maoVista = false;
    this.pontos = null;          // ultima mao lida (63 numeros, Y para cima)
    this.janela = [];            // movimento recente
    this.tempos = [];
    this.rastro = [];            // caminho da mao: um Z feito com calma nao cabe na janela
    this.temposRastro = [];
    this.quadros = 0;            // quadros processados desde o inicio
    this.quadrosComMao = 0;
    this.ultimoQuadro = 0;
    this.instantes = [];
    this.luz = 255;
  }

  async abrir() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("sem-camera");
    this.arquivos ??= await FilesetResolver.forVisionTasks(WASM);
    this.detector ??= await this.#criar();
    await this.#ligar();
    if (!this.rodando) { this.rodando = true; this.#laco(); }
  }

  async #ligar() {
    this.fluxo = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
    });
    this.video.srcObject = this.fluxo;
    await this.video.play();
  }

  fechar() {
    this.rodando = false;
    this.fluxo?.getTracks().forEach(t => t.stop());
  }

  // Sempre no processador: ali os pontos saem iguais aos do jogo. Na placa de
  // video eles mudam ate 10 pixels, o bastante para trocar a letra lida.
  #criar() {
    return HandLandmarker.createFromOptions(this.arquivos, {
      baseOptions: { modelAssetPath: MODELO, delegate: "CPU" },
      runningMode: "VIDEO", numHands: 1,
      minHandDetectionConfidence: 0.5, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5
    });
  }

  get fps() {
    const t = this.instantes;
    return t.length < 2 ? 0 : 1000 * (t.length - 1) / (t.at(-1) - t[0]);
  }
  get aspecto() { return this.tela.width / this.tela.height; }

  esquecerMovimento() { this.janela = []; this.tempos = []; this.rastro = []; this.temposRastro = []; }

  // Um passo por quadro NOVO da camera
  #laco() {
    if (!this.rodando) return;
    const v = this.video, passo = () => { if (v.readyState >= 2) this.#processar(); this.#laco(); };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(passo);
    else setTimeout(() => requestAnimationFrame(passo), 20);
  }

  // Le a mao na janela que comeca em x. Devolve { pontos de 0 a 1 no quadro
  // inteiro, nota } ou null
  #detectar(x, l, larg, alt) {
    const c = this.recorte.getContext("2d", { willReadFrequently: true });
    c.drawImage(this.video, x, 0, l, alt, 0, 0, l, alt);
    this.carimbo = Math.max(this.carimbo + 1, performance.now());   // sempre crescente
    const r = this.detector.detectForVideo(this.recorte, this.carimbo);
    if (!r.landmarks.length) return null;
    // A profundidade usa a unidade do eixo X, entao acompanha a largura
    return { nota: r.handedness[0][0].score,
      pontos: r.landmarks[0].map(m => ({ x: (x + m.x * l) / larg, y: m.y, z: m.z * l / larg })) };
  }

  #procurar(larg, alt) {
    const l = Math.min(larg, Math.round(alt * 4 / 3)), sobra = larg - l;
    if (this.recorte.width !== l || this.recorte.height !== alt) {
      this.recorte.width = l; this.recorte.height = alt; this.esquerda = null;
    }
    let achado = null;
    if (this.esquerda !== null) {
      this.#deslizar(l, sobra);
      // Se falhar, a segunda leitura procura a mao do zero no mesmo lugar
      achado = this.#detectar(this.esquerda, l, larg, alt) ?? this.#detectar(this.esquerda, l, larg, alt);
    }
    if (!achado) {
      // Uma area por quadro: centro, esquerda, centro, direita
      const meio = Math.round(sobra / 2), x = [meio, 0, meio, sobra][this.vez++ % 4];
      achado = this.#detectar(x, l, larg, alt);
      // A primeira leitura parte so da palma e sai grosseira; a segunda ja
      // parte dos 21 pontos
      if (achado) achado = this.#detectar(x, l, larg, alt) ?? achado;
      this.esquerda = achado ? x : null;
      this.centro = null;
    }
    if (achado) {
      const xs = achado.pontos.map(p => p.x * larg), ys = achado.pontos.map(p => p.y * alt);
      const menor = Math.min(...xs), maior = Math.max(...xs), centro = (menor + maior) / 2;
      this.velocidade = this.centro === null ? 0 : centro - this.centro;
      this.centro = centro;
      this.tamanho = Math.max(maior - menor, Math.max(...ys) - Math.min(...ys));
    }
    return achado;
  }

  // Leva a janela atras da mao sem saltos: o MediaPipe guarda onde a mao estava
  // DENTRO da imagem. Mesma conta de _deslizar em rastreador_maos.py.
  #deslizar(l, sobra) {
    const falta = this.centro + this.velocidade - (this.esquerda + l / 2);
    if (Math.abs(falta) < Math.max(l / 2 - 0.8 * this.tamanho, 0.1 * l)) return;
    const passo = 0.2 * this.tamanho;
    const anda = this.velocidade + Math.max(-passo, Math.min(passo, falta - this.velocidade));
    this.esquerda = Math.round(Math.max(0, Math.min(sobra, this.esquerda + anda)));
  }

  #processar() {
    const v = this.video, tela = this.tela, agora = performance.now();
    const w = v.videoWidth, h = v.videoHeight;
    if (tela.width !== w || tela.height !== h) { tela.width = w; tela.height = h; }
    const c = tela.getContext("2d");
    c.drawImage(v, 0, 0, w, h);

    const r = this.#procurar(w, h);
    this.instantes.push(agora);
    if (this.instantes.length > 30) this.instantes.shift();
    this.quadros++;
    this.ultimoQuadro = agora;
    if (this.quadros % 30 === 1) this.#medirLuz();

    const nota = r ? r.nota : 0;
    const vista = nota >= (this.maoVista ? PARA_MANTER : PARA_ACHAR);
    if (vista) this.vistaEm = agora;
    else if (this.maoVista && agora - this.vistaEm < TOLERANCIA) return;  // falha passageira
    this.maoVista = vista;
    if (!vista) {
      this.pontos = null;
      // Mao rapida borra a imagem e some por instantes no meio do sinal
      if (!(agora - this.vistaEm <= ESQUECER_APOS)) this.esquecerMovimento();
      return;
    }

    this.quadrosComMao++;
    const p = new Float64Array(63);
    r.pontos.forEach((m, i) => { p[3*i] = m.x; p[3*i+1] = 1 - m.y; p[3*i+2] = m.z; });
    this.pontos = p;
    if (agora - (this.tempos.at(-1) ?? -Infinity) >= PASSO_DA_JANELA) {
      this.janela.push(p); this.tempos.push(agora);
      while (this.tempos[0] < agora - JANELA) { this.tempos.shift(); this.janela.shift(); }
      this.rastro.push(p); this.temposRastro.push(agora);
      while (this.temposRastro[0] < agora - RASTRO) { this.temposRastro.shift(); this.rastro.shift(); }
    }
    this.#desenhar(c, r.pontos, w, h);
  }

  #medirLuz() {
    const { width, height } = this.recorte;
    const d = this.recorte.getContext("2d").getImageData(0, 0, width, height).data;
    let soma = 0, n = 0;
    for (let i = 0; i < d.length; i += 4 * 97) { soma += (d[i] + d[i+1] + d[i+2]) / 3; n++; }
    this.luz = soma / n;
  }

  #desenhar(c, m, w, h) {
    const t = Math.max(w * 0.75, h * 0.75);
    c.lineWidth = Math.max(2, t / 210); c.strokeStyle = "#22d3c5"; c.fillStyle = "#fff";
    c.beginPath();
    for (const [a, b] of OSSOS) { c.moveTo(m[a].x * w, m[a].y * h); c.lineTo(m[b].x * w, m[b].y * h); }
    c.stroke();
    for (const q of m) { c.beginPath(); c.arc(q.x * w, q.y * h, t / 180, 0, 7); c.fill(); }
  }
}
