# PontoSync

**PontoSync** é um aplicativo web simples, rápido e 100% local para sincronizar as batidas de ponto da empresa, acompanhar suas horas trabalhadas em tempo real e manter o controle do seu banco de horas sem planilhas manuais.

Todos os dados ficam salvos diretamente no navegador (`localStorage`), sem necessidade de servidor, cadastro ou envio de informações para terceiros.

## Principais Recursos

- **Cálculo automático da jornada e banco de horas**: contabiliza horas trabalhadas, intervalo de almoço, saldo diário, semanal e mensal, além de suportar saldo inicial acumulado.
- **Tolerância CLT (Art. 58 §1º)**: aplica automaticamente a tolerância configurável (padrão de 10 minutos diários) no cálculo do saldo.
- **Expediente em aberto (ao vivo)**: quando há batidas ímpares no dia, calcula o tempo decorrido até o momento e projeta o horário previsto de saída (com ou sem almoço).
- **Colagem rápida de batidas**: extrai horários (`HH:MM` ou `H:MM`) de textos colados de sistemas de ponto, remove duplicados e ordena cronologicamente.
- **Marcações especiais**: suporte a dias de `folga`, `feriado` e `atestado` (com meta zerada; caso haja trabalho registrado, todo o tempo conta como saldo positivo).
- **Exportação e Backup**:
  - **CSV** compatível com Excel em português (separado por `;` e com UTF-8 BOM).
  - **JSON** completo para backup e restauração de configurações e registros.

## Como Usar Localmente

Como o projeto utiliza ES Modules nativos (`type="module"`), basta servir a pasta por qualquer servidor HTTP estático (ou publicar diretamente no GitHub Pages):

### Com Python

```bash
python -m http.server 8080
```

Depois, abra no navegador:

- Aplicação: `http://localhost:8080/`
- Suíte de testes automatizados: `http://localhost:8080/tests/test.html`

## Executando os Testes

A suíte de testes não possui dependências externas e roda diretamente no navegador via ES Modules.

1. Inicie um servidor HTTP local na raiz do projeto (ex.: `python -m http.server 8080`).
2. Acesse `http://localhost:8080/tests/test.html`.
3. O resultado (`ALL_TESTS_PASSED` ou `TESTS_FAILED`) será exibido na tela e armazenado em `window.__TEST_RESULTS__`.

## Estrutura do Projeto

```text
ponto-sync/
├── src/
│   └── js/
│       ├── timeMath.js      # Funções puras de cálculo de horas, tolerância CLT e agregações
│       └── storage.js       # Persistência em localStorage, mutações de estado, CSV/JSON e dados demo
├── tests/
│   ├── test.html            # Executor visual de testes no navegador
│   └── timeMath.test.js     # Testes unitários para timeMath.js e storage.js
├── .gitignore
└── README.md
```
