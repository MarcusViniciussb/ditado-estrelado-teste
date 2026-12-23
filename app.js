// Conducao do teste com usuario: 27 letras, 5 tentativas de ate 10 segundos.
import { Reconhecedor, LETRAS, temMovimento } from "./reconhecedor.js";

const VERSAO = "web-1.4";
const TENTATIVAS = 5, LIMITE = 10000, SEGURAR = 350, INTERVALO = 100;
const CHAVE = "ditado-estrelado-teste";
const $ = id => document.getElementById(id);
const dormir = ms => new Promise(r => setTimeout(r, ms));

let camera, reconhecedor, teste, interromper = null, som;

// ── Inicio ──────────────────────────────────────────────────────────────────

const salvar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(teste)); } catch { /* sem espaco: segue na memoria */ } };
const total = LETRAS.length * TENTATIVAS;

function mostrar(tela) {
  for (const t of ["inicio", "teste", "fim"]) $("tela-" + t).hidden = t !== tela;
  scrollTo(0, 0);
}

let guardado = null;
try { guardado = JSON.parse(localStorage.getItem(CHAVE)); } catch { /* ilegivel: comeca de novo */ }
if (guardado?.tentativas) {
  $("retomar").hidden = false;
  $("perfil").hidden = true;
  $("retomar-nome").textContent = guardado.perfil.nome;
  $("retomar-feito").textContent = guardado.tentativas.length + " de " + total + " tentativas";
}

// Ultima opcao: quem nao vai terminar envia o que fez. O teste continua guardado.
const mostrarParcial = t => {
  const n = t.tentativas.length;
  document.querySelectorAll(".parcial").forEach(b => { b.hidden = n < TENTATIVAS || n >= total; });
};
document.querySelectorAll(".parcial").forEach(b => {
  b.onclick = () => {
    interromper = "pausa";     // a tentativa em andamento nao conta
    teste ??= guardado;
    const feitas = Math.floor(teste.tentativas.length / TENTATIVAS);
    if (!confirm("Você já fez " + feitas + " de " + LETRAS.length + " letras. O teste completo ajuda muito mais a pesquisa.\n\n"
      + "Se for só cansaço ou falta de tempo, clique em Cancelar. Você pode fechar a página e continuar outro dia, "
      + "de onde parou, neste mesmo aparelho.\n\nBaixar um arquivo incompleto mesmo assim?")) return;
    alert("Arquivo salvo em Downloads: " + baixar() + ". Envie-o para quem passou este link a você.\n\n"
      + "O teste continua guardado aqui, se puder terminar depois.");
  };
});
if (guardado?.tentativas) mostrarParcial(guardado);

$("b-descartar").onclick = () => {
  if (!confirm("O teste em andamento será apagado deste aparelho. Continuar?")) return;
  localStorage.removeItem(CHAVE);
  $("retomar").hidden = true;
  $("perfil").hidden = false;
};
$("b-retomar").onclick = () => {
  teste = guardado;
  if (teste.tentativas.length >= total) terminar(); else comecar($("b-retomar"));
};
$("perfil").onsubmit = e => {
  e.preventDefault();
  const d = new FormData(e.target);
  teste = {
    versao: VERSAO, inicio: new Date().toISOString(), interrupcoes: 0, tentativas: [],
    perfil: { nome: d.get("nome").trim(), idade: d.get("idade"), mao: d.get("mao"), libras: d.get("libras") }
  };
  comecar(e.submitter ?? e.target.querySelector("button"));
};

$("b-ligar").disabled = false;   // so depois de a pagina estar pronta

async function comecar(botao) {
  const texto = botao.textContent;
  botao.disabled = true;
  botao.textContent = "Preparando a câmera...";
  try {
    som ??= new AudioContext();
    som.resume();
    if (!reconhecedor) {
      const r = await fetch("dados/banco.json");
      if (!r.ok) throw new Error("banco");
      reconhecedor = new Reconhecedor(await r.json());
    }
    if (!camera) {
      const { Camera } = await import("./camera.js");
      camera = new Camera($("camera"));
    }
    await camera.abrir();
  } catch (erro) {
    console.error(erro);
    botao.disabled = false;
    botao.textContent = texto;
    alert(erro.name === "NotAllowedError" ? "A câmera foi bloqueada. Libere o acesso à câmera nas permissões do site e tente de novo."
        : erro.name === "NotFoundError" || erro.message === "sem-camera" ? "Nenhuma câmera foi encontrada neste navegador. Tente pelo Chrome ou Edge."
        : erro.name === "NotReadableError" ? "A câmera está em uso por outro programa. Feche-o e tente de novo."
        : "Não foi possível preparar o teste. Confira a internet e tente de novo.");
    return;
  }
  navigator.wakeLock?.request("screen").catch(() => {});
  salvar();
  mostrar("teste");
  setInterval(() => { $("sem-mao").hidden = camera.maoVista; }, 200);
  await conferirCamera();
  await conduzir();
}

// ── Etapas ──────────────────────────────────────────────────────────────────

function clicar(texto) {
  const b = $("b-seguir");
  b.textContent = texto; b.hidden = false; b.disabled = false; b.focus();
  return new Promise(r => { b.onclick = () => { b.hidden = true; r(); }; });
}

async function conferirCamera() {
  $("letra").textContent = "";
  $("tipo").textContent = "Mostre a mão direita aberta";
  $("sinal").hidden = true;
  $("progresso").textContent = "Ajuste da câmera";
  let pronto = false, vistos = 0;
  const seguir = clicar("Está tudo certo, começar").then(() => { pronto = true; });
  $("b-seguir").disabled = true;
  while (!pronto) {
    vistos = camera.maoVista ? vistos + 1 : 0;
    if (vistos >= 5) $("b-seguir").disabled = false;
    $("recado").textContent =
        camera.luz < 60 ? "A imagem está escura. Acenda uma luz à sua frente."
      : camera.quadros > 30 && camera.fps < 10 ? "A câmera está lenta. Mais luz e menos programas abertos ajudam."
      : camera.maoVista ? "Mão encontrada. Mantenha essa distância durante o teste."
      : "Mostre a mão direita aberta, inteira dentro da imagem.";
    await Promise.race([dormir(200), seguir]);
  }
  const v = camera.video;
  teste.aparelho = {
    navegador: navigator.userAgent, camera: v.videoWidth + "x" + v.videoHeight,
    analisado: camera.recorte.width + "x" + camera.recorte.height
  };
  salvar();
}

async function conduzir() {
  $("sinal").hidden = false;
  while (teste.tentativas.length < total) {
    const feitas = teste.tentativas.length;
    const letra = LETRAS[Math.floor(feitas / TENTATIVAS)];
    preparar(letra);
    $("recado").textContent = feitas % TENTATIVAS === 0
      ? "Observe o sinal. Quando estiver pronto, comece: serão 5 tentativas."
      : interromper === "camera" ? "A câmera parou ou a janela ficou escondida. Deixe esta janela à vista e continue."
      : "Teste pausado. Continue quando estiver pronto.";
    await clicar(feitas % TENTATIVAS === 0 ? "Começar a letra " + letra : "Continuar a letra " + letra);
    await fazerLetra(letra);
  }
  terminar();
}

function preparar(letra) {
  $("letra").textContent = letra;
  $("tipo").textContent = temMovimento(letra) ? "sinal com movimento" : "sinal parado";
  $("sinal").src = "sinais/" + (letra === "Ç" ? "CEDILHA" : letra) + ".webp";
  $("sinal").alt = "Sinal da letra " + letra;
  $("barra").style.width = "0";
  marcar(letra);
}

function marcar(letra) {
  const feitas = teste.tentativas.filter(t => t.letra === letra);
  $("marcas").replaceChildren(...Array.from({ length: TENTATIVAS }, (_, i) => {
    const li = document.createElement("li"), t = feitas[i];
    li.textContent = t ? (t.aceita ? "✓" : "✗") : i + 1;
    if (t) { li.className = t.aceita ? "sim" : "nao"; li.ariaLabel = t.aceita ? "reconhecida" : "não reconhecida"; }
    return li;
  }));
  mostrarParcial(teste);
  $("progresso").textContent = "Letra " + (LETRAS.indexOf(letra) + 1) + " de " + LETRAS.length;
}

async function fazerLetra(letra) {
  interromper = null;
  $("b-pausar").hidden = $("b-pular").hidden = false;
  $("b-pausar").onclick = () => { interromper = "pausa"; };
  $("b-pular").onclick = () => { interromper = "pular"; };
  const daLetra = () => teste.tentativas.filter(t => t.letra === letra).length;

  while (daLetra() < TENTATIVAS && !interromper) {
    const numero = daLetra() + 1;
    const r = await tentar(letra, numero);
    if (!r) break;
    teste.tentativas.push({ letra, numero, versao: VERSAO, ...r });
    salvar();
    marcar(letra);
    $("recado").textContent = r.aceita ? "Reconhecida!" : "Não reconhecida desta vez.";
    document.querySelector(".moldura").classList.add(r.aceita ? "certo" : "errado");
    tocar(r.aceita);
    await dormir(800);
    document.querySelector(".moldura").classList.remove("certo", "errado");
    if (daLetra() < TENTATIVAS) await desfazerSinal(letra);
  }

  if (interromper === "pular") {
    while (daLetra() < TENTATIVAS)
      teste.tentativas.push({ letra, numero: daLetra() + 1, versao: VERSAO, aceita: false, situacao: "pulada" });
  } else if (interromper) teste.interrupcoes++;
  salvar();
  marcar(letra);
  $("contagem").textContent = "";
  $("b-pausar").hidden = $("b-pular").hidden = true;
}

const ler = letra => temMovimento(letra) ? reconhecedor.movimento(camera.janela, camera.rastro, camera.aspecto, letra)
                                        : reconhecedor.parada(camera.pontos, camera.aspecto);

// Cada tentativa e um sinal refeito, e nao a mesma mao que ficou parada. Nao e
// preciso abaixar a mao: basta o sistema deixar de ler a letra por um instante.
async function desfazerSinal(letra) {
  if (temMovimento(letra)) {
    $("recado").textContent = "Volte ao começo do movimento, sem abaixar a mão.";
    await dormir(700);
    return;
  }
  const inicio = performance.now();
  let desfeito = 0;
  while (!interromper && desfeito < 3) {
    $("recado").textContent = performance.now() - inicio < 5000
      ? "Relaxe os dedos e refaça o sinal, sem abaixar a mão."
      : "Ainda vejo a letra " + letra + ". Abra bem a mão ou tire-a da imagem por um instante.";
    await dormir(100);
    desfeito = camera.maoVista && camera.pontos && ler(letra).letra === letra ? 0 : desfeito + 1;
  }
}

async function tentar(letra, numero) {
  $("barra").style.width = "0";
  $("recado").textContent = "Tentativa " + numero + ": prepare-se.";
  for (const n of numero === 1 ? [2, 1] : [1]) {
    $("contagem").textContent = n;
    await dormir(700);
    if (interromper) return null;
  }
  $("contagem").textContent = "";
  $("recado").textContent = "Faça o sinal agora!";

  const parecidas = new Map();
  camera.esquecerMovimento();
  const inicio = performance.now(), q0 = camera.quadros, m0 = camera.quadrosComMao;
  let certoDesde = 0, leituras = 0, menor = Infinity, aceita = false, agora = inicio;

  while (agora - inicio < LIMITE) {
    await dormir(INTERVALO);
    agora = performance.now();
    // Janela escondida ou camera travada: a leitura fica velha, entao a
    // tentativa nao vale e sera refeita
    if (document.hidden || agora - camera.ultimoQuadro > 1000) interromper = "camera";
    if (interromper) return null;
    $("barra").style.width = Math.min(100, 100 * (agora - inicio) / LIMITE) + "%";
    if (!camera.maoVista || !camera.pontos) { certoDesde = 0; continue; }

    const r = ler(letra);
    if (r.parecida) {
      leituras++;
      const nome = r.letra ?? "nenhuma";
      parecidas.set(nome, (parecidas.get(nome) ?? 0) + 1);
      if (r.parecida === letra) menor = Math.min(menor, r.distancia);
    }
    $("recado").textContent = r.falta && r.parecida === letra
      ? "A mão está certa. Faça o movimento completo." : "Faça o sinal agora!";
    if (r.letra !== letra) { certoDesde = 0; continue; }
    certoDesde ||= agora;
    if (agora - certoDesde >= SEGURAR && agora - inicio <= LIMITE) { aceita = true; break; }
  }

  const q = camera.quadros - q0, topo = [...parecidas].sort((a, b) => b[1] - a[1])[0];
  return {
    aceita, situacao: "feita", tempo: +((agora - inicio) / 1000).toFixed(2),
    maoVista: q ? Math.round(100 * (camera.quadrosComMao - m0) / q) : 0,
    fps: +(1000 * q / (agora - inicio)).toFixed(1),
    maisLida: topo?.[0] ?? "", maisLidaPct: topo ? Math.round(100 * topo[1] / leituras) : 0,
    menorDistancia: Number.isFinite(menor) ? +menor.toFixed(2) : ""
  };
}

function tocar(certo) {
  if (!som || som.state !== "running") return;
  (certo ? [660, 880] : [220]).forEach((f, i) => {
    const o = som.createOscillator(), g = som.createGain(), t = som.currentTime + i * 0.12;
    o.frequency.value = f; o.connect(g).connect(som.destination);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.start(t); o.stop(t + 0.26);
  });
}

// ── Resultado ───────────────────────────────────────────────────────────────

function arquivo() {
  const colunas = ["versao", "participante", "idade", "mao_dominante", "libras", "inicio", "fim", "interrupcoes",
    "navegador", "camera", "quadro_analisado", "letra", "tipo", "tentativa", "aceita", "situacao",
    "tempo_s", "mao_vista_pct", "fps", "letra_mais_lida", "letra_mais_lida_pct", "menor_distancia"];
  const p = teste.perfil, a = teste.aparelho ?? {};
  const linhas = teste.tentativas.map(t => [t.versao ?? teste.versao, p.nome, p.idade, p.mao, p.libras, teste.inicio, teste.fim,
    teste.interrupcoes, a.navegador, a.camera, a.analisado, t.letra, temMovimento(t.letra) ? "movimento" : "parada",
    t.numero, t.aceita ? "sim" : "nao", t.situacao, t.tempo, t.maoVista, t.fps, t.maisLida, t.maisLidaPct, t.menorDistancia]);
  // Texto que comeca com = + - @ seria executado como formula na planilha
  const campo = v => typeof v === "number" ? String(v).replace(".", ",")
    : '"' + String(v ?? "").replace(/^[=+\-@]/, "'$&").replaceAll('"', '""') + '"';
  const texto = "\uFEFF" + [colunas, ...linhas].map(l => l.map(campo).join(";")).join("\r\n");
  const nome = p.nome.normalize("NFD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);
  return new File([texto], (teste.fim ? "teste_" : "teste_incompleto_") + nome + "_" + (teste.fim ?? new Date().toISOString()).slice(0, 10) + ".csv", { type: "text/csv" });
}

function baixar() {
  const a = document.createElement("a"), f = arquivo();
  a.href = URL.createObjectURL(f); a.download = f.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  $("recado-fim").textContent = "Arquivo salvo em Downloads: " + f.name + ". Anexe-o no WhatsApp ou no e-mail.";
  return f.name;
}

function terminar() {
  teste.fim ??= new Date().toISOString();
  salvar();
  camera?.fechar();
  $("progresso").textContent = "Concluído";
  mostrar("fim");
  const linha = (nome, filtro) => {
    const t = teste.tentativas.filter(filtro), s = t.filter(x => x.aceita).length;
    const tr = document.createElement("tr");
    tr.append(...[nome, s + " de " + t.length, (100 * s / t.length).toFixed(1).replace(".", ",") + "%"]
      .map(v => Object.assign(document.createElement("td"), { textContent: v })));
    return tr;
  };
  $("resumo").replaceChildren(linha("Paradas", t => !temMovimento(t.letra)),
    linha("Com movimento", t => temMovimento(t.letra)), linha("Todas", () => true));
  $("por-letra").replaceChildren(...LETRAS.map(l => Object.assign(document.createElement("span"), {
    textContent: l + " " + teste.tentativas.filter(t => t.letra === l && t.aceita).length + "/" + TENTATIVAS })));

  const f = arquivo(), pode = navigator.canShare?.({ files: [f] });
  $("b-enviar").hidden = !pode;
  $("b-baixar").classList.toggle("principal", !pode);
  $("b-baixar").onclick = baixar;
  $("b-enviar").onclick = async () => {
    try { await navigator.share({ files: [f], title: "Resultado do teste Ditado Estrelado" }); }
    catch (e) { if (e.name !== "AbortError") baixar(); }
  };
}
