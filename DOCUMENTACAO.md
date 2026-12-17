# Documentação Técnica e Conceitual — Extensão EscolaRS

> **Versão da Extensão:** 0.6.1 (release limitada ao dashboard de notas, com edição de notas)
> **Plataforma:** Google Chrome (Manifest V3)  
> **Público-Alvo:** Professores da rede pública estadual do Rio Grande do Sul (SEDUC-RS / PROCERGS)  
> **Repositório:** [https://github.com/EduardoLBorges/escolaRS-extensao](https://github.com/EduardoLBorges/escolaRS-extensao)

---

## 1. Visão Geral e Motivação

O **EscolaRS** é o sistema oficial de gestão escolar do Estado do Rio Grande do Sul, desenvolvido pela **PROCERGS** (Companhia de Processamento de Dados do Estado do Rio Grande do Sul) para a **SEDUC-RS** (Secretaria da Educação).

Embora o portal web oficial (`professor.escola.rs.gov.br`) permita o lançamento de notas, ele impõe diversos desafios à rotina docente:
1. **Ausência de visão holística:** O professor precisa abrir disciplina por disciplina e turma por turma, sem uma visão panorâmica do rendimento dos estudantes.
2. **Cálculos manuais:** A conferência de médias trimestrais/semestrais e cálculo de notas mínimas para aprovação no fechamento do ano exigem esforço repetitivo.
3. **Exportação limitada:** Dificuldade para extrair relatórios estruturados para análise pedagógica em planilhas eletrônicas.

### Objetivo do Projeto
A **Extensão EscolaRS** opera como uma camada de aprimoramento e produtividade (Power-Tool) integrada ao navegador Google Chrome. Ela consome diretamente a API REST interna da PROCERGS, oferecendo:
- Um **Dashboard Analítico** com médias ponderadas, alertas pedagógicos e gráficos de desempenho;
- Uma **Linguagem de Consulta (DSL de Filtros)** para encontrar alunos sob quaisquer critérios pedagógicos;
- **Edição de notas de período** com rascunho local persistido até a confirmação da gravação.

---

## 2. Arquitetura do Sistema

A extensão segue a especificação **Chrome Extension Manifest V3**, dividida em contextos especializados que se comunicam através de `chrome.storage.local` e `chrome.runtime.sendMessage`.

```mermaid
flowchart TB
    subgraph Portal["Portal Oficial SEDUC/PROCERGS"]
        PORTAL_WEB["professor.escola.rs.gov.br / soe.rs.gov.br"]
        OIDC_STORAGE["localStorage / IndexedDB (ise_professor)"]
    end

    subgraph ContentScript["Content Script (content.js)"]
        CS_EXTRACT["Extrai nrDoc e Refresh Token do DOM/Storage/IndexedDB"]
    end

    subgraph ServiceWorker["Background Service Worker"]
        EVENT_CONTROLLER["ExtensionEventController"]
        MESSAGE_CONTROLLER["RuntimeMessageController"]
        AUTH_SERVICE["AuthenticationService"]
        CACHE_REPOSITORY["DashboardCacheRepository"]
        AUTH_WEBREQ["webRequest: captura Bearer e nrDoc"]
        AUTH_MGR_SW["AuthManager"]
        DASH_SERVICE_SW["DashboardService"]
    end

    subgraph Storage["Persistência do Navegador (chrome.storage.local)"]
        TOKENS["escolaRsToken / escolaRsRefreshToken / nrDoc"]
        CACHE["dashboardCache / rascunho de notas"]
    end

    subgraph UI["Interfaces da Extensão (HTML5 / ES6 Modules / CSS)"]
        DASHBOARD["ui/dashboard (Dashboard de Notas)"]
    end


    subgraph ProcergsAPI["API REST PROCERGS & SOE Auth"]
        API_PROCERGS["secweb.procergs.com.br/ise-escolars-professor/rest/professor"]
        AUTH_SOE["www.soe.rs.gov.br/soeauth/connect/token"]
    end

    PORTAL_WEB -.-> CS_EXTRACT
    OIDC_STORAGE -.-> CS_EXTRACT
    CS_EXTRACT -->|Salva credenciais| TOKENS

    PORTAL_WEB -->|Requisições HTTP| AUTH_WEBREQ
    EVENT_CONTROLLER --> AUTH_WEBREQ
    EVENT_CONTROLLER --> AUTH_SERVICE
    MESSAGE_CONTROLLER --> DASH_SERVICE_SW
    MESSAGE_CONTROLLER --> CACHE_REPOSITORY
    AUTH_WEBREQ -->|Salva Bearer e nrDoc| TOKENS

    TOKENS <--> AUTH_MGR_SW
    AUTH_MGR_SW <--> AUTH_SOE
    AUTH_MGR_SW --> API_PROCERGS

    DASH_SERVICE_SW --> API_PROCERGS
    DASH_SERVICE_SW --> CACHE

    UI <--> TOKENS
    UI <--> CACHE
    UI -->|fetchEscolaRS via AuthManager| API_PROCERGS
```

### Componentes Principais

| Componente | Arquivo Principal | Responsabilidade |
| :--- | :--- | :--- |
| **Manifest V3** | `manifest.json` | Metadados, permissões (`storage`, `tabs`, `notifications`, `webRequest`) e host permissions do portal/API. |
| **Service Worker** | `background.js`, `background/` | Inicializa os módulos de background; controladores conectam eventos do Chrome e mensagens, o serviço valida a sessão e o repositório persiste o cache do dashboard. |
| **Content Script** | `content.js` | Executa no contexto do portal EscolaRS para ler silenciosamente tokens OIDC e o `nrDoc` do banco IndexedDB `ise_professor` e enviá-los ao service worker via mensagem; não grava tokens por conta própria. |
| **Auth Storage** | `auth/authStorage.js` | Decide o armazenamento da autenticação: access token em `chrome.storage.session`, refresh token criptografado com AES-GCM e chave não exportável no IndexedDB da extensão, migração do formato antigo e limpeza na troca de professor/logout. |
| **Auth Manager** | `auth/authManager.js` | Singleton responsável por fornecer tokens válidos, verificar expiração de JWT e orquestrar renovação silenciosa ou interativa. |
| **API Client** | `api/escolaRS.js` | Cliente HTTP centralizado para a API Procergs com controle de concorrência, retries e timeouts via `AbortController`. |
| **Serviços** | `services/*.js` | Lógica de negócio do dashboard e exportação para Excel, separada da interface. |
| **Filtro Parser** | `utils/filtroParser.js` | Motor léxico e sintático da DSL de busca combinada (notas, recuperações, projeções, regex, etc.). |

---

## 3. Fluxo de Autenticação e Segurança (Auth Pipeline)

A extensão funciona de forma **completamente transparente** para o professor: não é necessário digitar login ou senha dentro da extensão.

### 3.1. Fontes de Captura de Credenciais

1. **Interceptação de Headers (`chrome.webRequest`):**  
   O service worker monitora requisições para `*.procergs.com.br` e `professor.escola.rs.gov.br` (não monitora o host de autenticação `www.soe.rs.gov.br`).
   - Ao detectar o header `Authorization: Bearer <JWT>`, extrai o token e o registra via `AuthStorage` (sessão, não disco).
   - Ao detectar chamadas à rota `listarEscolasDoProfessorEChamadas/<nrDoc>`, captura o número de documento (`nrDoc` / CPF) do professor. Token e documento da mesma requisição são registrados juntos.

2. **Inspeção de Storage do Portal (`content.js`):**  
   Quando o professor navega pelo portal, o content script varre:
   - `localStorage` e `sessionStorage`: Procura chaves do cliente OIDC (`refresh_token`, `access_token`, `id_token` e perfil do usuário).
   - `indexedDB` (`ise_professor` → object store `usuario`): Recupera o registro persistido do usuário autenticado para obter seu `nrDoc`.

O content script não grava tokens diretamente: ele agrupa capturas próximas e as envia ao service worker pela ação `captureAuthentication`, aceita apenas do frame principal nas origens oficiais do portal/SOE. Isso é necessário porque `chrome.storage.session` é restrito a contextos confiáveis e o IndexedDB acessível ao content script pertence à origem do portal, não à da extensão.

O login OIDC em si ocorre no portal/SOE (Authorization Code com PKCE, conforme HAR de 28/11/2026). A extensão não envia credenciais nem processa o callback OIDC; ela lê tokens disponíveis no storage do portal e captura o Bearer nas chamadas compatíveis. O refresh silencioso da extensão usa `grant_type=refresh_token`; se falhar, abre o portal para o usuário autenticar novamente.

### 3.2. Ciclo de Vida do Token (`AuthManager`)

```mermaid
sequenceDiagram
    autonumber
    actor Prof as Professor / Página UI
    participant AM as AuthManager
    participant SW as Background Service Worker
    participant SOE as SOE Auth Server (RS)
    participant API as API REST PROCERGS

    Prof->>AM: getValidToken()
    alt Token em memória válido e não expirado (exp > now + 30s)
        AM-->>Prof: Retorna Token atual
    else Token ausente ou JWT expirado
        AM->>SW: _doRefresh()
        alt Possui refresh_token salvo no storage
            SW->>SOE: POST /connect/token (grant_type=refresh_token)
            SOE-->>SW: Retorna novo access_token e refresh_token
            SW-->>AM: Atualiza cache e chrome.storage
            AM-->>Prof: Retorna novo Token
        else Falha no refresh_token ou inexistente
            SW->>Prof: Abre popup 450x650 em professor.escola.rs.gov.br
            Note over Prof,SW: Aguarda login do usuário e captura novo token
            SW-->>AM: Token capturado via webRequest
            AM-->>Prof: Retorna novo Token
        end
    end
    Prof->>API: fetchEscolaRS(endpoint, Bearer Token)
    alt Retorno 401 ou 403
        API-->>Prof: Falha de Autorização
        Prof->>AM: handleAuthFailure(staleToken)
        AM->>SW: Dispara novo ciclo de renovação
        SW-->>Prof: Token revalidado
        Prof->>API: Segunda tentativa (Retry)
    end
```

- **Margem de Segurança:** Tokens JWT são considerados expirados 30 segundos antes do timestamp `exp` real, prevenindo requisições rejeitadas no trânsito.
- **Singleton de Refresh:** Se múltiplas requisições assíncronas detectarem expiração simultaneamente, todas aguardam a mesma `_refreshPromise`, evitando rajadas de requisições à SOE.

### 3.3. Armazenamento de Autenticação (pacote v2)

| Dado | Onde fica | Observações |
| :--- | :--- | :--- |
| Access token | `chrome.storage.session` | Some ao fechar o navegador. Sem `storage.session` (Chrome antigo), fica só em memória no contexto atual; nunca é gravado em `chrome.storage.local`. |
| Refresh token | `chrome.storage.local`, criptografado | AES-GCM via WebCrypto, chave de 256 bits **não exportável** guardada no IndexedDB da origem da extensão (`escolaRS-auth-v2`). Nunca é gravado em texto puro: se a criptografia falhar, o refresh é descartado e o fluxo degrada para novo login no portal. |
| `client_id` e `nrDoc` | `chrome.storage.local` | Identificadores não secretos. |

- **Migração:** instalações antigas são migradas na subida do service worker e na primeira leitura: o access token sai de `storage.local` para a sessão e o refresh token em texto puro é criptografado e apagado.
- **Expiração do refresh guardado:** no máximo **30 dias** desde que foi guardado (`REFRESH_TOKEN_MAX_AGE_MS` em `auth/authStorage.js`); cada rotação bem-sucedida renova o carimbo. Vencido o prazo, a autenticação persistida é removida e o próximo uso pede login no portal.
- **Troca de professor e logout:** quando o `nrDoc` muda, access token, refresh token, `client_id` e cache do dashboard do professor anterior são limpos antes de guardar os dados novos. Se o documento for removido (logout detectável), a limpeza inclui o próprio `nrDoc`.
- **Limitação honesta da criptografia:** ela protege contra a leitura direta dos arquivos do perfil do Chrome (cópia da pasta, backup, outro programa lendo o disco). Ela **não** protege contra código malicioso executando dentro da própria extensão ou contra alguém usando o navegador já aberto e autenticado — nesses casos, a chave pode ser usada para descriptografar, ainda que não possa ser exportada.

---

## 4. Integração com a API do EscolaRS

As chamadas são centralizadas em [api/escolaRS.js](api/escolaRS.js). A base da API é `https://secweb.procergs.com.br/ise-escolars-professor/rest/professor`. As rotas pedagógicas usam autenticação Bearer e JSON (`Content-Type: application/json`).

### Endpoints

Todos os caminhos são relativos à base acima.

| Método | Caminho | Parâmetros | Uso |
| :---: | :--- | :--- | :--- |
| `GET` | `/listarEscolasDoProfessorEChamadas/{nrDoc}` | Documento do professor | Carrega escolas, turmas e disciplinas do professor. |
| `GET` | `/listarAulasDaTurmaComResultado/{turmaId}/{discId}/{idRecHumano}/false` | Turma, disciplina e recurso humano | Carrega alunos, aulas, períodos e resultados. |
| `GET` | `/buscarFotoDoAluno/{matricula}/{idTurma}` | Matrícula e turma | Carrega dados e foto do estudante. |
| `GET` | `/listarAvaliacoesTurma/{turmaId}/{discId}/{profId}` | Turma, disciplina e professor/recurso humano | Fallback do dashboard para resolver o ID do período na pré-visualização oficial. |
| `GET` | `/v2/calcularAproveitamentos/professor/{idRecHumano}/turma/{turmaId}/disciplina/{discId}/periodo/{periodoId}/area/false` | Professor, turma, disciplina e período | Calcula aproveitamentos. O cliente consome `calculosAproveitamentos`, incluindo soma, média e IDs de aluno. |
| `POST` | `/gravarResultadoPeriodoEmLista/turma/{idTurma}/disciplina/{idDisciplina}/rh/{idProfessor}/periodo/{idPeriodo}` | Array JSON | Grava resultados de período. |

### Estruturas GET observadas

As estruturas abaixo foram observadas nos exemplos de `amostras/` e nos campos consumidos pelo cliente.

- `/listarEscolasDoProfessorEChamadas`: objeto do professor com `nome`, `idRecHumano`, `escolas` e `avaliacoesProximas`. Escolas contêm turmas e disciplinas.
- `/listarAulasDaTurmaComResultado`: objeto com `alunos`, `aulas`, `conceitos`, `periodos`, `periodoAtual` e `mascaraNota`. Alunos incluem `matricula`, `idTurma`, `situacao` e `listaResultados`; períodos incluem ID, descrição e datas.
- `/listarAvaliacoesTurma`: array de períodos com `id` e `descricao`; nesta release, o dashboard usa apenas esses campos como fallback para identificar o período.
- `/buscarFotoDoAluno`: objeto do aluno com dados cadastrais, situação e `fotoBase64`.

`/v2/calcularAproveitamentos/...` não tem amostra própria; os campos citados descrevem somente o consumo observado no código.

### Payloads POST

#### `/gravarResultadoPeriodoEmLista`

Array de itens com `idAluno`, `idTurma`, `idDisciplina`, `idProfessor`, `idPeriodo`, `aproveitamento` (string ou `null`), `tpExpRes` e `area` (boolean). `idArea` é opcional e só deve ser enviado quando vier preenchido no resultado do aluno. A chamada usa a rota `/gravarResultadoPeriodoEmLista/turma/{idTurma}/disciplina/{idDisciplina}/rh/{idProfessor}/periodo/{idPeriodo}`; todos os itens enviados em lote compartilham esses identificadores de rota. `idAproveitAval` e `idResultadoPeriodo` também são incluídos por aluno quando existem no resultado, inclusive em períodos regulares.

### Respostas POST observadas

- `/gravarResultadoPeriodoEmLista`: array de objetos com `falhou`, `mensagem`, `obj` e `codStatusHttp`. `obj` representa o resultado retornado pelo servidor e pode diferir do payload enviado.

As amostras disponíveis representam respostas de sucesso. A integração deve verificar o status HTTP e, quando presente, o campo `falhou`. O cliente da extensão lança erro em respostas HTTP não exitosas e inclui o corpo de erro na mensagem.

### Autenticação e comportamento HTTP

O Service Worker pode renovar a sessão em `POST https://www.soe.rs.gov.br/soeauth/connect/token`. O corpo usa `application/x-www-form-urlencoded` com `grant_type=refresh_token`, `refresh_token` e `client_id`. A resposta esperada contém `access_token` e `token_type`, podendo incluir um novo `refresh_token`.

`fetchEscolaRS` só aceita rotas relativas de uma allowlist (`ALLOWED_ENDPOINT_PATTERNS` em `api/escolaRS.js`): URL absoluta, traversal (`../`), query/fragmento e rotas desconhecidas são rejeitados antes de obter o token. `fetchEscolaRS` usa `GET` por padrão, serializa corpos JSON, aplica timeout de 30 segundos e realiza até duas tentativas. Em `401` ou `403`, delega a renovação ao `AuthManager` e repete a chamada com o token atualizado. Timeout e respostas HTTP não exitosas geram erro; o corpo de erro é incluído na mensagem.

---

## 5. Regras de Negócio e Cálculo Pedagógico

O módulo [utils/notas.js](file:///home/eduardo/repo/escolaRS-extensao/utils/notas.js) implementa com rigor as normas da SEDUC-RS para os diferentes regimes de ensino:

### 5.1. Sistema Trimestral (Ensino Fundamental e Médio Regular)
- Três trimestres com **pesos 3, 3 e 4**:
  $$\text{Média Final} = \frac{T_1 \times 3 + T_2 \times 3 + T_3 \times 4}{10}$$
- A aprovação direta exige **Média Final $\ge 6,0$**.

### 5.2. Sistema Semestral (EJA — Educação de Jovens e Adultos)
- Dois semestres com média aritmética simples:
  $$\text{Média Final} = \frac{S_1 + S_2}{2}$$

### 5.3. Estudos de Recuperação (ER)
- Se um aluno realiza o Exame de Recuperação correspondente ao período (ex: $ER_1$, $ER_2$ ou $ER_3$), o sistema compara a nota regular com a nota do exame:
  $$\text{Nota Efetiva do Período} = \max(\text{Nota Regular}, \text{Nota ER})$$
- Na interface, notas provenientes de recuperação que superaram a nota regular são sinalizadas com um asterisco visual (ex: `6,5*`).

### 5.4. Projeção de Nota Mínima para Aprovação
No período de fechamento (3º Trimestre ou 2º Semestre), a extensão calcula automaticamente a nota mínima que o aluno precisa atingir para fechar o ano com média 6,0:

- **No 3º Trimestre:**
  $$T_3 \ge \frac{60 - 3 \times (T_1 + T_2)}{4}$$
- **No 2º Semestre (EJA):**
  $$S_2 \ge 12 - S_1$$

O sistema classifica o aluno em quatro estados de projeção:
1. **Garantido (`status = 'garantido'`):** O aluno já acumula pontos suficientes para aprovação mesmo tirando 0 no período final.
2. **Normal (`status = 'normal'`):** Nota necessária calculada entre $0,1$ e $10,0$.
3. **Exame (`status = 'exame'`):** A nota necessária ultrapassaria $10,0$, indicando necessidade de realização de exame final/recuperação.
4. **Pendente (`status = 'pendente'`):** Notas de períodos anteriores ainda não foram lançadas.

### 5.5. Tratamento de Alunos Inativos
Alunos com situação diferente de ativa (transferidos, evadidos, cancelados) são identificados visualmente com estilo atenuado (cinza) e o motivo entre parênteses (ex: `(Transferido)`). **São excluídos dos cálculos de médias e indicadores de aprovação da turma**, impedindo distorções nos dados estatísticos.

---

## 6. Motor de Busca e DSL de Filtros (`filtroParser.js`)

A extensão possui um analisador léxico e compilador de predicados embutido ([utils/filtroParser.js](file:///home/eduardo/repo/escolaRS-extensao/utils/filtroParser.js)), permitindo que o professor faça buscas avançadas no campo de busca de alunos:

```mermaid
flowchart LR
    INPUT["String de Busca (ex: t1 < 6 or rec1 > t1)"] --> TOKENIZER["Tokenizador (splitByOr + extractTokens)"]
    TOKENIZER --> COMPILER["Compilador de Predicados (compileToken)"]
    COMPILER --> EXECUTOR["Executores de Avaliação (matchesCompiledFilter)"]
    EXECUTOR --> RENDER["Exibição Instantânea na Tabela"]
```

### Exemplos de Consultas Suportadas:

| Categoria | Sintaxe | Significado Pedagógico |
| :--- | :--- | :--- |
| **Notas por Período** | `t1 < 6` ou `t2 >= 8` | Alunos com nota abaixo de 6 no 1º Trimestre ou $\ge 8$ no 2º. |
| **Recuperações** | `rec1 > 6` ou `er2 < 6` | Filtra pelo resultado do Exame de Recuperação do período. |
| **Comparação Relativa** | `rec1 > t1` | Alunos que melhoraram a nota através da recuperação. |
| **Intervalos** | `t1: 4..6` ou `4 <= t1 <= 6` | Alunos com nota do 1º Trimestre entre 4,0 e 6,0. |
| **Média Geral** | `media < 6` ou `med >= 7` | Alunos com média final abaixo de 6 ou acima de 7. |
| **Situação e Status** | `aprov`, `recup`, `reprov` | Filtra pelo status de resultado final do aluno. |
| **Metas de Fechamento** | `precisa:garantido` ou `precisa <= 4` | Alunos já garantidos ou que precisam de no máximo 4,0 no 3º Trim. |
| **Pendências** | `semnota`, `t1:vazio`, `sem:rec1` | Alunos com notas pendentes ou sem nota no 1º Trimestre. |
| **Alertas de Inconsistência** | `alerta:er` | Identifica notas de ER lançadas sem nota regular correspondente. |
| **Operadores Lógicos** | `t1 < 6 or t2 < 6` | Disjunção com operador `or` ou `ou`. |
| **Negação** | `!aprov` ou `not t1 < 6` | Alunos que não atendem à condição. |
| **Expressões Regulares** | `/^maria/i` | Busca por nome usando expressões regulares completas. |

---

## 7. Módulos da Interface do Usuário

Esta release disponibiliza somente o dashboard de notas:

### Dashboard de Notas (`ui/dashboard/`)
- **Organização Hierárquica:** Agrupamento por Escola $\rightarrow$ Turma $\rightarrow$ Disciplina.
- **Estatísticas em Tempo Real:** Total de alunos ativos, turmas, média geral, percentual de aprovados e gráficos comparativos gerados com Chart.js.
- **Edição Direta de Resultados de Período:** Modo "Editar" onde o professor clica diretamente sobre a nota no período, altera o valor pelo tooltip e grava todas as mudanças pendentes em lote via `gravarResultadoPeriodoEmLista`. Alterações ainda não sincronizadas ficam salvas como rascunho local mínimo (identificadores e valores, sem nome/foto) em `chrome.storage.local`, são restauradas ao recarregar a página com marca visual de pendência e o aviso de alterações não salvas, e só saem do rascunho quando a API confirma a gravação; itens com erro continuam pendentes. O rascunho é descartado ao voltar ao valor original, na troca de professor/logout e quando não corresponde mais aos dados atuais (órfão ou conflito com valor oficial alterado por fora). Quando a API confirma a gravação, apenas os itens confirmados são refletidos no cache do dashboard (preservando o `fetchedAt` original), para recarregar a página já mostrar a nota nova sem precisar sincronizar; pendentes/com erro não entram no cache.
- **Pré-visualização Oficial:** Consulta à API de cálculo de aproveitamentos da Procergs para conferir a consolidação antes do envio oficial.
- **Exportação XLSX:** Gera arquivo Excel completo contendo uma aba por turma com formatação condicional brasileira.

---

## 8. Estrutura de Diretórios do Projeto

```
escolaRS-extensao/
├── manifest.json              # Manifesto V3 da extensão Chrome
├── background.js              # Service Worker (eventos de rede, webRequest, cache)
├── content.js                 # Content script injetado no portal para extração de tokens
├── LICENSE                    # Licença do projeto (MIT)
├── README.md                  # Apresentação do projeto e guia rápido
├── DOCUMENTACAO.md            # Este documento técnico e conceitual
│
├── api/
│   └── escolaRS.js            # Cliente HTTP centralizado para a API PROCERGS
│
├── auth/
│   ├── authStorage.js         # Armazenamento de autenticação (sessão + refresh criptografado)
│   └── authManager.js         # Gerenciador central de tokens, expiração JWT e refresh
│
├── services/
│   ├── dashboardService.js    # Orquestração de busca e batch de turmas do dashboard
│   └── exportService.js       # Geração de planilhas consolidadas XLSX do dashboard
│
├── utils/
│   ├── aluno.js               # Funções de filtragem e tratamento de situação de alunos
│   ├── dom.js                 # Utilitário para criação dinâmica de elementos HTML (createEl)
│   ├── filtroParser.js        # Analisador léxico e compilador de queries de busca
│   ├── notas.js               # Regras pedagógicas, pesos trimestrais e cálculo de médias
│   ├── rascunhosPeriodo.js    # Rascunho local da edição de notas
│   └── string.js              # Helpers de sanitização de strings e chaves
│
├── libs/
│   ├── chart.umd.min.js       # Gráficos estatísticos no dashboard (Chart.js)
│   └── xlsx.mini.min.js       # Versão compacta da biblioteca SheetJS
│
├── ui/
│   ├── libs/
│   │   └── lucide.min.js      # Biblioteca de ícones (Lucide Icons)
│   └── dashboard/
│       ├── dashboard.html     # Página do Dashboard de Notas
│       ├── dashboard.css      # Estilização do Dashboard
│       └── dashboard.js       # Lógica de interface, filtros e renderização do Dashboard
│
└── images/
    ├── dashboard_anonimizado.png
    └── icons/                 # Ícones da extensão (16px, 48px, 128px)
```

---

## 9. Como Instalar e Desenvolver

### Requisitos
- Navegador Google Chrome, Brave, Edge ou qualquer navegador baseado em Chromium.
- Conta ativa de professor no sistema EscolaRS.

### Instalação em Modo Desenvolvedor
1. Clone o repositório em uma pasta local:
   ```bash
   git clone https://github.com/EduardoLBorges/escolaRS-extensao.git
   ```
2. Abra o Chrome e acesse `chrome://extensions/`.
3. No canto superior direito, ative a opção **Modo do desenvolvedor**.
4. Clique no botão **Carregar sem compactação** (ou *Load unpacked*).
5. Selecione a pasta raiz `escolaRS-extensao`.
6. Acesse o portal `https://professor.escola.rs.gov.br/` e faça login normalmente.
7. Clique no ícone da extensão no navegador para abrir o Dashboard.

---

## 10. Considerações de Privacidade e Segurança de Dados

- **Processamento 100% Local:** A extensão **não possui servidor externo próprio nem telemetria**. Credenciais, dados de alunos, fotos e notas permanecem no navegador do usuário — access token só na sessão, refresh token criptografado em repouso (ver seção 3.3) — e trafegam exclusivamente entre o navegador e os servidores oficiais do Governo do Estado do RS (`*.procergs.com.br` e `*.rs.gov.br`).
- **Anonimização em Demonstrações:** Qualquer documentação ou imagem pública do projeto utiliza dados fictícios ou anonimizados em conformidade com as diretrizes da LGPD (Lei Geral de Proteção de Dados).
- **Sem Interceptação de Senhas:** A extensão não armazena nem manipula senhas; utiliza estritamente os tokens de sessão já emitidos pelo servidor de identidade do Estado (SOE).
- **Minimização de exposição:** a extensão não declara `web_accessible_resources`, portanto nenhum site pode carregar suas páginas ou scripts; mensagens internas ao service worker (renovação de token, foto de aluno e dados do dashboard) só são aceitas de páginas da própria extensão, e a captura de autenticação só é aceita do content script no frame principal das origens oficiais do portal/SOE. O cache do dashboard expira em 12 horas e é limpo quando o documento do professor muda, evitando reter dados de alunos entre usuários no mesmo navegador.
