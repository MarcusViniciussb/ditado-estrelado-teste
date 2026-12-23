# Teste de reconhecimento no navegador

Conduz o teste com usuário a distância: 27 letras, cinco tentativas de até dez
segundos cada, com o mesmo critério do modo "Aprenda os sinais" (o sinal precisa
ser reconhecido por 0,35 s seguidos). Entre as tentativas não é preciso abaixar a
mão, mas o sinal tem de ser desfeito: a próxima só começa quando o sistema deixa
de ler a letra. No fim gera um CSV com uma linha por
tentativa; quem não terminar pode baixar um arquivo incompleto pelo link discreto
no fim da tela, sem perder o que fez. A imagem da câmera não é gravada nem enviada.

- `reconhecedor.js`: o método de `Assets/ReconhecedorLibras.cs`. Conferido contra
  o C# em 790 casos (706 parados, 84 com movimento), com decisões iguais em todos,
  e em 1.168 movimentos simulados, completos e incompletos.
- `camera.js`: MediaPipe 0.10.35, a versão usada no jogo, sempre no processador.
  Na placa de vídeo os pontos mudam até 10 pixels.
- `dados/banco.json`: as 557 amostras de `Assets/MeuAlfabeto.asset` (515 paradas
  e 42 com movimento). Precisa ser refeito se o banco mudar.
- `sinais/`: a mão 3D do jogo, exportada quadro a quadro.

Diferença para o jogo no computador: não há filtro de rosto, e a janela que
acompanha a mão tem um tamanho só (4:3, na altura inteira da imagem).

A câmera só funciona em endereço `https` ou `localhost`, e a primeira abertura
precisa de internet.
