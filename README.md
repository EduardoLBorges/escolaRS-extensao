# Dashboard de Notas EscolaRS

Extensão para Google Chrome que permite **visualizar, filtrar, analisar e exportar notas de alunos** do sistema EscolaRS através de um dashboard interativo.

A ferramenta foi criada para **facilitar o trabalho de professores**, permitindo analisar rapidamente o desempenho das turmas e exportar dados organizados em planilhas.

**Versão atual: 0.6.1**

> Esta é a versão **release**, limitada ao dashboard de notas com edição de notas. Ela não inclui registro de chamadas, lançamento de avaliações por instrumento nem leitura óptica de gabaritos.

---

# Motivação

O portal do EscolaRS oferece acesso às notas dos alunos, porém **não possui ferramentas adequadas para análise pedagógica ou exportação estruturada dos dados**.

Esta extensão foi desenvolvida para:

- facilitar a visualização das notas
- automatizar cálculos de médias
- permitir filtragem eficiente de dados
- gerar planilhas organizadas para análise ou relatórios
- auxiliar professores na gestão das turmas

---

# Dashboard

![Dashboard do sistema](images/dashboard_anonimizado.png)

*Imagem com dados anonimizados para preservar a privacidade dos alunos.*

---

# Funcionalidades

## Dashboard de Visualização

- Visualização organizada por **turma, disciplina e aluno**
- Interface simples e rápida
- Atualização dinâmica dos dados

---

## Filtros Dinâmicos

Permite filtrar os dados por:

- **Escola**
- **Turma**
- **Nome do aluno**
- **Alunos inativos**, pelo botão de ícone ao lado dos filtros

Os filtros funcionam em tempo real, facilitando a navegação em turmas grandes.

## Edição de Notas

Ative **Editar** no menu do dashboard e clique em uma nota no período para alterá-la pelo tooltip. Notas regulares e de ER podem ser editadas; deixe o campo vazio para limpar a nota. Use **Salvar alterações** para enviar as mudanças ao EscolaRS. Alterações ainda não sincronizadas ficam guardadas como rascunho local mínimo e são restauradas como pendentes ao recarregar a página, até a gravação ser confirmada. Depois de salvar, a nota confirmada já aparece ao recarregar a página, sem precisar sincronizar de novo.

---

## Cálculo Automático de Médias

A extensão calcula automaticamente as médias dos alunos.

### Trimestral

```

Média = (T1 × 3 + T2 × 3 + T3 × 4) ÷ 10

```

---

## Suporte a Recuperação (ER)

Notas de **Estudos de Recuperação (ER)** são consideradas no cálculo final quando disponíveis.

---

## Gestão de Alunos Inativos

Alunos inativos são tratados de forma diferenciada:

- exibidos em **cinza**
- não interferem nos cálculos estatísticos
- não possuem valores numéricos

Isso evita distorções na média da turma.

---

## Estatísticas em Tempo Real

O dashboard apresenta indicadores automáticos como:

- número de alunos ativos
- médias calculadas
- status de aprovação

---

## Exportação para Excel (XLSX)

É possível exportar os dados filtrados para uma planilha Excel.

Características da exportação:

- **uma aba por turma**
- dados organizados por disciplina
- formatação numérica brasileira
- compatível com Excel, LibreOffice e Google Sheets

---

# Estrutura do Projeto

```
escolaRS-extensao/
├── manifest.json              # Configuração da extensão (Manifest V3)
├── background.js              # Service Worker (autenticação e dashboard)
├── content.js                 # Captura da sessão no portal EscolaRS
├── api/                       # Cliente HTTP da API do EscolaRS
├── auth/                      # Autenticação e armazenamento seguro
├── services/                  # Dashboard e exportação XLSX
├── ui/dashboard/              # Interface do dashboard de notas
├── utils/                     # Regras de notas, filtros e rascunho de edição
├── libs/                      # Chart.js e SheetJS compacto
└── images/icons/              # Ícones da extensão
```

---

# Instalação

Clone o repositório:

```

git clone [https://github.com/EduardoLBorges/escolaRS-extensao.git](https://github.com/EduardoLBorges/escolaRS-extensao.git)

```

Abra o Chrome e acesse:

```

chrome://extensions

```

Ative o **Modo do Desenvolvedor**.

Clique em **Carregar extensão não empacotada** e selecione a pasta:

```

escolaRS-extensao

```

Depois faça login normalmente no **portal EscolaRS**.

---

# Como Usar

## Aplicar filtros

Use os campos do dashboard para selecionar:

- escola
- turma
- aluno específico

Os dados serão atualizados automaticamente.

---

## Exportar dados

1. Aplique os filtros desejados  
2. Clique em **Exportar XLSX**  
3. O arquivo será gerado automaticamente com uma aba por turma

---

# Status de Alunos

| Status | Critério |
|------|------|
| Aprovado | Média ≥ 6,0 |
| Recuperação | Média entre 5,0 e 5,9 |
| Reprovado | Média < 5,0 |
| Inativo | Não entra nos cálculos |

---

# Tecnologias Utilizadas

- Chrome Extension **Manifest V3**
- **JavaScript (ES6+)**
- **HTML5**
- **CSS3**
- **Service Worker**
- **XLSX.js** para geração de planilhas

---

# Requisitos

- Navegador **Google Chrome**
- Autenticação ativa no sistema **EscolaRS**
- Permissão para carregar extensões locais

---

# Roadmap (Evoluções Futuras)

Possíveis melhorias:

- estatísticas de aprovação
- comparação entre turmas
- exportação em PDF
- dashboard com indicadores pedagógicos
- análise de distribuição de notas

---

# Contribuição

Sugestões e melhorias são bem-vindas.

1. Faça um fork do projeto  
2. Crie uma branch para sua feature

```

git checkout -b minha-feature

```

3. Envie um pull request

---

# Licença

Este projeto está licenciado sob a **MIT License**.

---

# Autor

**Eduardo L. Borges**

GitHub:  
https://github.com/EduardoLBorges
