// Reconhecedor de letras do Ditado Estrelado para o navegador.
//
// Mesmo metodo e mesmos valores de Assets/ReconhecedorLibras.cs: vizinhos mais
// proximos (K = 5) nas letras paradas e DTW nas letras com movimento. Qualquer
// mudanca la precisa ser repetida aqui para os resultados serem comparaveis.
//
// Uma mao e um vetor de 63 numeros (x, y, z de 21 pontos), com Y para cima.

const K = 5, PESO_ANGULOS = 0.25, PESO_CONTATOS = 0.5;
const GIRO_MAXIMO = 40 * Math.PI / 180;
const LIMITE_PARADA = 12, LIMITE_MOVIMENTO = 9, VANTAGEM = 0.95;
const ASPECTO_DO_BANCO = 4 / 3, CRUZAMENTO_MINIMO = 0.03;

export const LETRAS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZÇ"];
const COM_MOVIMENTO = new Set([..."HJKWXZÇ"]);
export const temMovimento = letra => COM_MOVIMENTO.has(letra);

const TRIOS = [[0,1,2],[1,2,3],[2,3,4],[0,5,6],[5,6,7],[6,7,8],[0,9,10],[9,10,11],
  [10,11,12],[0,13,14],[13,14,15],[14,15,16],[0,17,18],[17,18,19],[18,19,20]];
const ABERTURAS = [[1,5],[5,9],[9,13],[13,17]];
const CONTATOS = [[4,8],[4,12],[4,16],[4,20],[8,12],[12,16],[16,20],
  [4,5],[4,9],[4,13],[4,17],[8,5],[12,9],[16,13],[20,17]];

const distancia = (a, i, b, j) => Math.hypot(
  a[3*i] - b[3*j], a[3*i+1] - b[3*j+1], a[3*i+2] - b[3*j+2]);

function angulo(p, a, centro, b) {
  let ab = 0, aa = 0, bb = 0;
  for (let e = 0; e < 3; e++) {
    const u = p[3*a+e] - p[3*centro+e], v = p[3*b+e] - p[3*centro+e];
    ab += u * v; aa += u * u; bb += v * v;
  }
  const n = Math.sqrt(aa * bb);
  return n < 1e-15 ? 0 : Math.acos(Math.max(-1, Math.min(1, ab / n)));
}

// Os pontos chegam de 0 a 1 em cada eixo; o banco foi gravado em quadro 4:3
function daCamera(p, aspecto) {
  const f = aspecto / ASPECTO_DO_BANCO, r = new Float64Array(63);
  for (let i = 0; i < 63; i += 3) { r[i] = p[i] * f; r[i+1] = p[i+1]; r[i+2] = p[i+2] * f; }
  return r;
}

// Relativa ao pulso, com a palma endireitada (ate 40 graus) e tamanho 1
function normalizar(p) {
  const r = new Float64Array(63);
  for (let i = 0; i < 63; i++) r[i] = p[i] - p[i % 3];
  const ex = r[27], ey = r[28];
  if (ex * ex + ey * ey >= 1e-10) {
    const g = Math.max(-GIRO_MAXIMO, Math.min(GIRO_MAXIMO, Math.atan2(ex, ey)));
    const co = Math.cos(g), se = Math.sin(g);
    for (let i = 0; i < 63; i += 3) {
      const x = r[i], y = r[i+1];
      r[i] = x * co - y * se; r[i+1] = x * se + y * co;
    }
  }
  let t = Math.hypot(r[27], r[28], r[29]);
  if (t < 0.0001) t = 1;
  for (let i = 0; i < 63; i++) r[i] /= t;
  return r;
}

function caracteristicas(p) {
  const pos = normalizar(p);
  return {
    pos,
    ang: [...TRIOS.map(([a, b, c]) => angulo(p, a, b, c)),
          ...ABERTURAS.map(([a, b]) => angulo(p, a, 0, b))],
    con: CONTATOS.map(([a, b]) => distancia(pos, a, pos, b))
  };
}

// Indicador e medio cruzados, o que so o R faz: com cruzamento, U e V saem da
// disputa. Ver DedosCruzados no C#.
function dedosCruzados(p) {
  const longe = i => Math.hypot(p[3*i], p[3*i+1], p[3*i+2]);
  if (longe(8) <= longe(6) || longe(12) <= longe(10) ||
      longe(16) >= 1.05 * longe(14) || longe(20) >= 1.05 * longe(18)) return false;
  const px = p[15] - p[51], py = p[16] - p[52];       // palma: do minimo para o indicador
  return (p[24] - p[36]) * px + (p[25] - p[37]) * py < -CRUZAMENTO_MINIMO * (px * px + py * py);
}

function entreMaos(a, b) {
  let d = 0;
  for (let i = 0; i < 21; i++) d += distancia(a, i, b, i);
  return d;
}

// Custo medio por passo do melhor alinhamento no tempo entre dois movimentos
function custoDTW(a, b) {
  const m = b.length;
  let antes = new Float64Array(m + 1).fill(Infinity), agora = new Float64Array(m + 1);
  antes[0] = 0;
  for (const quadro of a) {
    agora[0] = Infinity;
    for (let j = 1; j <= m; j++)
      agora[j] = entreMaos(quadro, b[j-1]) + Math.min(antes[j], agora[j-1], antes[j-1]);
    [antes, agora] = [agora, antes];
  }
  return antes[m] / (a.length + m);
}

// O movimento foi mesmo feito? O banco guarda cada quadro em relacao ao pulso,
// entao o DTW ve a forma e o giro da mao, mas nao o caminho dela no ar. Regras e
// limites de MovimentoCompleto no C#, medidos em palmas. O Z usa o no do
// indicador: com a mao rapida, o rastreador dobra o dedo por engano.
const TRACO_DO_Z = 0.3, QUADROS_DAS_OUTRAS = 45, TRECHO = 21, GIRO_DO_H = 0.35, GIRO_DO_J = 0.5, DESLOCAMENTO_MINIMO = 0.5, TREMOR_MINIMO = 0.15;
const extensao = v => Math.max(...v) - Math.min(...v);

export function movimentoCompleto(letra, rastro, aspecto) {
  if (letra !== "Z") rastro = rastro.slice(-QUADROS_DAS_OUTRAS);
  const n = rastro.length;
  if (n < 6) return false;
  const palma = Math.max(1e-4, rastro.map(p => Math.hypot((p[27] - p[0]) * aspecto, p[28] - p[1],
    (p[29] - p[2]) * aspecto)).sort((a, b) => a - b)[n >> 1]);
  const k = 3 * (letra === "Ç" ? 8 : letra === "Z" || letra === "X" ? 5 : 12);
  const x = rastro.map(p => p[k] * aspecto / palma), y = rastro.map(p => p[k+1] / palma);
  const lado = rastro.map(p => (p[15] - p[51]) * aspecto / palma);
  switch (letra) {
    case "Z": return desenhouZ(x, y);
    case "H": return extensao(lado) >= GIRO_DO_H;
    case "J": return extensao(lado) >= GIRO_DO_J;
    case "Ç": return viradas(x, TREMOR_MINIMO).length >= 4 || viradas(y, TREMOR_MINIMO).length >= 4;
    default:  return Math.hypot(extensao(x), extensao(y)) >= DESLOCAMENTO_MINIMO;
  }
}

// Pontos em que o valor muda de sentido, contando o inicio e o fim
function viradas(v, minimo) {
  const lista = [];
  let menor = 0, maior = 0, extremo = 0, sentido = 0;
  for (let i = 1; i < v.length; i++) {
    if (sentido === 0) {
      if (v[i] < v[menor]) menor = i;
      if (v[i] > v[maior]) maior = i;
      if (v[maior] - v[menor] < minimo) continue;
      sentido = menor < maior ? 1 : -1;
      lista.push(Math.min(menor, maior));
      extremo = i;
    } else if ((v[i] - v[extremo]) * sentido > 0) extremo = i;
    else if ((v[extremo] - v[i]) * sentido >= minimo) { lista.push(extremo); sentido = -sentido; extremo = i; }
  }
  if (sentido !== 0) lista.push(extremo);
  return lista;
}

// Lado, diagonal para baixo e lado de novo
function desenhouZ(x, y) {
  const v = viradas(x, TRACO_DO_Z);
  for (let i = 0; i + 3 < v.length; i++) {
    const [a, b, c, d] = v.slice(i, i + 4);
    const cima = Math.abs(x[b] - x[a]), diagonal = Math.abs(x[c] - x[b]), baixo = Math.abs(x[d] - x[c]);
    if (y[b] - y[c] >= Math.max(0.2, 0.3 * diagonal) && Math.abs(y[b] - y[a]) <= 0.7 * cima &&
        Math.abs(y[d] - y[c]) <= 0.7 * baixo && baixo >= 0.6 * diagonal) return true;
  }
  return false;
}

const NADA = { letra: null, parecida: null, distancia: Infinity };

export class Reconhecedor {
  constructor(banco) {
    this.paradas   = banco.estaticas.map(([nome, p]) => ({ nome, ...caracteristicas(p) }));
    this.dinamicas = banco.dinamicas.map(([nome, q]) => ({ nome, quadros: q.map(normalizar) }));
  }

  // Devolve { letra: aceita ou null, parecida: a mais proxima, distancia }
  parada(pontos, aspecto) {
    const m = caracteristicas(daCamera(pontos, aspecto));
    const cruzados = dedosCruzados(m.pos);
    const lista = this.paradas.filter(b => !cruzados || (b.nome !== "U" && b.nome !== "V")).map(b => {
      let ang = 0, con = 0;
      for (let i = 0; i < m.ang.length; i++) ang += Math.abs(m.ang[i] - b.ang[i]);
      for (let i = 0; i < m.con.length; i++) con += Math.abs(m.con[i] - b.con[i]);
      return { nome: b.nome, d: entreMaos(m.pos, b.pos) + PESO_ANGULOS * ang + PESO_CONTATOS * con };
    }).sort((a, b) => a.d - b.d);

    const forca = new Map(), melhor = new Map();
    for (const { nome, d } of lista.slice(0, K)) {
      forca.set(nome, (forca.get(nome) ?? 0) + 1 / (d + 0.5));
      if (!melhor.has(nome)) melhor.set(nome, d);
    }
    const parecida = [...forca].reduce((a, b) => b[1] > a[1] ? b : a)[0];
    const rival = lista.find(c => c.nome !== parecida)?.d ?? Infinity;
    return this.#decidir(parecida, melhor.get(parecida), rival, LIMITE_PARADA);
  }

  // falta: a forma da mao esta certa, mas o movimento ainda nao foi completado
  movimento(janela, rastro, aspecto, esperada) {
    const r = this.#forma(janela, aspecto);
    // Z desenhado por inteiro, mas com a forma mal lida no fim: vale a forma
    // vista em outro trecho do mesmo desenho
    if (esperada === "Z" && r.letra !== "Z" && movimentoCompleto("Z", rastro, aspecto))
      for (let i = 0; i + TRECHO <= rastro.length; i += TRECHO >> 1) {
        const t = this.#forma(rastro.slice(i, i + TRECHO), aspecto);
        if (t.letra === "Z") return t;
      }
    return !r.letra || movimentoCompleto(r.letra, rastro, aspecto) ? r : { ...r, letra: null, falta: true };
  }

  #forma(janela, aspecto) {
    if (janela.length < 6) return NADA;
    const atual = janela.map(p => normalizar(daCamera(p, aspecto))), menor = new Map();
    for (const { nome, quadros } of this.dinamicas) {
      const c = custoDTW(atual, quadros);
      if (c < (menor.get(nome) ?? Infinity)) menor.set(nome, c);
    }
    const [[parecida, d], segunda] = [...menor].sort((a, b) => a[1] - b[1]);
    return this.#decidir(parecida, d, segunda?.[1] ?? Infinity, LIMITE_MOVIMENTO);
  }

  #decidir(parecida, distancia, rival, limite) {
    const aceita = distancia < limite && distancia < VANTAGEM * rival;
    return { letra: aceita ? parecida : null, parecida, distancia };
  }
}
