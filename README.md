# Relatório Técnico: Implementação Multi-Paradigma de Concorrência
**Problema do Produtor-Consumidor com Buffer Circular — C (pthreads) vs Go (goroutines)**

---

## 🚀 Como Executar a Apresentação e as Demos

Para visualizar a apresentação interativa (que inclui slides teóricos e as demos rodando diretamente no navegador), siga os passos abaixo no terminal da pasta do projeto. O guia cobre tanto ambientes baseados em Unix (Linux/Mac) quanto Windows.

### Pré-requisitos
Certifique-se de ter instalado em sua máquina:
- **Python 3.8+**
- **Compilador C** (`gcc` e `make`) para rodar as demos em C.
- **Go** para rodar as demos em Go.

### Passos para Execução

**1. Crie o Ambiente Virtual (Apenas na primeira vez)**
```bash
python -m venv .venv
```

**2. Ative o Ambiente Virtual**
*   **Linux / macOS:**
    ```bash
    source .venv/bin/activate
    ```
*   **Windows (PowerShell):**
    ```powershell
    .\.venv\Scripts\Activate.ps1
    ```
*   **Windows (Command Prompt):**
    ```cmd
    .venv\Scripts\activate.bat
    ```

**3. Instale as Dependências**
```bash
pip install -r requirements.txt
```

**4. Inicie o Servidor FastAPI**
```bash
python run.py
```

Acesse no seu navegador: **http://localhost:8000** (Você será redirecionado automaticamente para a apresentação).

---

## 1. Introdução e Objetivo

O presente trabalho aborda a implementação e análise comparativa do problema clássico do **Produtor-Consumidor com Buffer Circular**, explorando dois paradigmas distintos de suporte à concorrência:
1. **Memória Compartilhada com Sincronização Explícita**: Implementado em **C** utilizando a biblioteca **POSIX Threads (pthreads)**.
2. **Passagem de Mensagens via CSP (Communicating Sequential Processes)**: Implementado em **Go** utilizando construções nativas da linguagem (**goroutines** e **channels**).

O objetivo principal é entender como diferentes níveis de abstração afetam o gerenciamento de recursos pelo sistema operacional, a facilidade de implementação, o overhead de execução e a segurança na prevenção de falhas de concorrência clássicas como **condições de corrida** (*race conditions*) e **bloqueios mútuos** (*deadlocks*).

---

## 2. Abstração de Baixo Nível: C com POSIX Threads (pthreads)

Na implementação em C, o buffer circular é uma região física de memória global compartilhada entre as threads produtoras e consumidoras. A concorrência exige que o desenvolvedor gerencie ativamente a sincronização das threads de forma manual.

Os códigos-fonte detalhados das implementações estão disponíveis em:
- [Solução Correta com Mutex e Variáveis de Condição](c/producer_consumer.c)
- [Simulação de Deadlock Silencioso](c/producer_consumer_deadlock.c)
- [Demonstração de Condição de Corrida sem Proteção](c/race_condition.c)

### 2.1. Sincronização de Competição (Exclusão Mútua)
A **sincronização de competição** visa garantir que apenas uma thread acesse a seção crítica (leitura/escrita no buffer) por vez, evitando corrupção de memória. 
Na nossa implementação, isso é garantido pelo uso de um mutex POSIX (`pthread_mutex_t mutex`):
```c
pthread_mutex_lock(&mutex);
// --- Seção Crítica (Acesso Exclusivo ao Buffer) ---
buffer[in] = item;
in = (in + 1) % BUFFER_SIZE;
count++;
pthread_mutex_unlock(&mutex);
```
O mutex atua como um semáforo binário de exclusão mútua. Qualquer thread que tente adquirir o mutex bloqueado será colocada em estado de espera bloqueada pelo escalonador do SO, suspendendo seu consumo de CPU.

### 2.2. Sincronização de Cooperação (Atraso de Tarefas)
A **sincronização de cooperação** ocorre quando uma thread precisa esperar que outra execute uma ação específica antes de continuar (por exemplo, o consumidor deve esperar que o produtor insira um item no buffer vazio, e o produtor deve esperar que o consumidor libere espaço no buffer cheio).
Em C, isso foi resolvido utilizando variáveis de condição (`pthread_cond_t cond_full, cond_empty`) associadas ao mutex:
- **Produtor bloqueia quando cheio**:
  ```c
  while (count == BUFFER_SIZE) {
      pthread_cond_wait(&cond_full, &mutex);
  }
  ```
- **Consumidor acorda o produtor após consumir**:
  ```c
  pthread_cond_signal(&cond_full);
  ```
A chamada `pthread_cond_wait` libera o mutex associado de forma atômica e bloqueia a thread chamadora. Quando sinalizada por outra thread, ela readquire o mutex antes de retornar, garantindo a integridade lógica da seção crítica.

### 2.3. Gerenciamento de Recursos e Prevenção de Deadlocks
Uma falha grave em C é esquecer de liberar um mutex adquirido ou sinalizar variáveis de condição. 
- No arquivo [producer_consumer_deadlock.c](c/producer_consumer_deadlock.c#L37), demonstramos um **deadlock silencioso**: o produtor propositalmente não sinaliza `cond_empty` após inserir itens. Consequentemente, as threads consumidoras adormecem para sempre em `cond_empty`, e eventualmente o buffer enche, fazendo com que o produtor adormeça em `cond_full`. O programa congela por completo sem qualquer alerta do sistema operacional.
- Para prevenir vazamento de recursos e bloqueios indesejados, todos os caminhos de execução liberam os mutexes e as estruturas de concorrência são desalocadas ao final da rotina principal:
  ```c
  pthread_mutex_destroy(&mutex);
  pthread_cond_destroy(&cond_full);
  pthread_cond_destroy(&cond_empty);
  ```

---

## 3. Abstração de Alto Nível: Go com CSP (Communicating Sequential Processes)

A linguagem Go adota a filosofia derivada de CSP de **passagem de mensagens**, eliminando o compartilhamento explícito de estado de memória sob a máxima: 
> *"Não se comunique compartilhando memória; em vez disso, compartilhe memória se comunicando."*

A implementação em Go pode ser vista em:
- [Solução Correta com Canais Síncronos/Bufferizados](go/main.go)
- [Demonstração de Deadlock Detectado pelo Runtime](go/deadlock.go)

### 3.1. Sincronização de Competição Implícita
Em Go, o buffer circular de capacidade 5 é abstraído por um canal de inteiros bufferizado (`chan int`):
```go
buffer := make(chan int, bufferSize) // bufferSize = 5
```
A sincronização de exclusão mútua é garantida de forma transparente e segura pelo próprio runtime de Go, gerenciando o acesso à estrutura de dados do canal internamente sem que o desenvolvedor tenha de manipular travas manuais.

### 3.2. Eliminação de Espera Ocupada (Busy Waiting) e Bloqueio Nativo
Os canais em Go possuem propriedades de bloqueio semântico intrínsecas:
- Se o canal estiver cheio (`len(buffer) == 5`), qualquer goroutine que tentar escrever (`buffer <- item`) será bloqueada e suspensa no escalonador de Go, aguardando que um leitor libere espaço.
- Se o canal estiver vazio (`len(buffer) == 0`), os consumidores (`<-buffer`) bloquearão instantaneamente, aguardando dados.
Esta sinalização implícita elimina qualquer necessidade de *busy waiting* (loops de consulta constante que consomem CPU) ou uso explícito de travas externas e variáveis de condição.

### 3.3. Detecção Automática de Deadlock no Runtime
Diferente de C, que trava silenciosamente quando ocorre um impasse, o runtime do Go monitora ativamente o estado de todas as goroutines do sistema.
No arquivo [deadlock.go](go/deadlock.go#L29), simulamos um travamento total em que a thread principal e as goroutines ficam presas esperando canais vazios sem nenhum produtor ativo. O runtime detecta que não há nenhuma rotina capaz de desbloquear o sistema (nenhum progresso futuro é possível) e encerra a execução com um pânico explícito de deadlock:
```text
fatal error: all goroutines are asleep - deadlock!
```

---

## 4. Análise Comparativa Avançada

### 4.1. Tabela Comparativa de Abstrações

| Critério | C com pthreads | Go (Golang) |
| :--- | :--- | :--- |
| **Modelo de Concorrência** | Memória Compartilhada com Mutex / Condições | Passagem de Mensagens (Canais / CSP) |
| **Tipo de Threads** | Kernel Threads (Mapeamento 1:1) | Goroutines (Lightweight, M:N) |
| **Sincronização de Competição** | Explícita (`pthread_mutex_t`) | Implícita (Gerenciada internamente no Canal) |
| **Sincronização de Cooperação** | Explícita (`pthread_cond_t`) | Bloqueio Nativo do Canal |
| **Consumo Inicial de RAM/Pilha** | Alto (Normalmente 2MB a 8MB por thread) | Muito baixo (Cerca de 2KB por goroutine) |
| **Escalonamento** | Gerenciado pelo Kernel do SO | Gerenciado pelo runtime de Go (M:N scheduler) |
| **Detecção de Erros** | Dinâmica (Apenas em tempo de execução) | Compilação (Tipagem) + Runtime (Deadlock checker) |

### 4.2. Threads Leves (Lightweight) vs. Threads Pesadas (Kernel Threads)
- **C/pthreads (Modelo 1:1)**: Cada pthread criada pelo programa em C mapeia diretamente para uma thread do kernel do sistema operacional. O custo de criação é elevado porque envolve syscalls (`clone`), alocação de uma pilha física de tamanho fixo significativo na memória RAM (de 1MB a 8MB dependendo do limite do SO) e a troca de contexto exige intervenção do kernel (carregando registros de CPU, tabelas de páginas, etc.).
- **Go (Modelo M:N)**: As goroutines são threads em espaço de usuário (threads leves). O runtime de Go cria um pool fixo de threads do sistema operacional (geralmente igual ao número de núcleos físicos da CPU) e multiplexa milhares de goroutines sobre essas threads. A pilha inicial de uma goroutine é de apenas **2KB** e cresce ou encolhe sob demanda. Como o escalonador de Go roda em espaço de usuário, as trocas de contexto de goroutines não exigem syscalls de kernel, tornando-as extremamente baratas (poucos nanossegundos).

### 4.3. "Compartilhar Memória para se Comunicar" vs. "Se Comunicar para Compartilhar Memória"
- **Em C**: As threads compartilham a variável de memória física `buffer`. Para garantir que esse compartilhamento não gere inconsistências (condições de corrida), elas utilizam travas externas de comunicação e sincronização (`mutex`). O canal de comunicação é a própria memória e a responsabilidade de mantê-la íntegra é do desenvolvedor.
- **Em Go**: O canal é o canalizador de dados. O envio de um dado por um canal síncrono transfere a posse lógica daquele dado do produtor para o consumidor. As goroutines não tocam na mesma área de memória sem que haja a passagem explícita de mensagem, minimizando drasticamente a possibilidade de *race conditions*.
- **Rendezvous síncrono**: Em canais sem buffer, o envio bloqueia até que o receptor esteja pronto. Esse comportamento de passagem síncrona de mensagens implementa nativamente o conceito clássico de *rendezvous*, onde ambas as tarefas se encontram e sincronizam no ponto de transferência.

### 4.4. Falhas Estáticas vs. Dinâmicas: Comparação com Ada
Mecanismos tradicionais como mutexes em C são altamente propensos a erros dinâmicos de lógica que o compilador do C é incapaz de detectar (ex: esquecer de liberar uma trava antes de retornar de uma função). 
Para efeito de estudo comparativo, linguagens estruturadas para concorrência de alta confiabilidade oferecem proteção estática:
- **Ada (Objetos Protegidos)**: Ada permite definir "Objetos Protegidos" (*protected objects*). O compilador de Ada garante estaticamente a exclusão mútua em tempo de compilação. Procedimentos de escrita e leitura dentro de objetos protegidos não exigem que o desenvolvedor crie locks explícitos; o compilador e o runtime injetam a segurança estrutural automaticamente. Qualquer tentativa de acesso incorreto é prevenida antes mesmo do programa rodar. Em comparação a C, onde os erros são lógicos e só aparecem de forma aleatória em tempo de execução, Ada fornece segurança matemática em nível de compilação.

---

## 5. Resposta à Pergunta Prática do Trabalho

### Pergunta Formulada:
> *"Se aumentarmos o número de produtores para 1000, qual implementação apresenta o menor consumo de recursos do sistema operacional e por quê?"*

### Resposta Analítica:
A implementação em **Go (Golang)** apresenta, de longe, o menor consumo de recursos do sistema operacional.

#### Justificativa Científica:

1. **Alocação de Memória RAM para Pilha (Stack Size)**:
   - **Em C (pthreads)**: Cada thread requer a alocação de uma pilha física gerenciada pelo sistema operacional. Por padrão, em sistemas Linux, o tamanho da pilha de uma thread é de **8 MB** (ou 2 MB se configurado manualmente). Criar 1000 pthreads resultaria em uma reserva virtual de **8 GB de RAM** (ou pelo menos **2 GB** de alocação real de memória física se as threads utilizarem suas pilhas).
   - **Em Go (goroutines)**: Cada goroutine inicia com uma pilha flexível de **2 KB**. Para 1000 goroutines, o consumo de memória é de aproximadamente **2.000 KB (2 MB)**. O consumo de memória das goroutines em Go para este cenário é cerca de **1000 vezes menor** do que em C.

2. **Troca de Contexto e Escalonamento pelo Kernel**:
   - **Em C (pthreads)**: Com 1000 pthreads ativas, o escalonador do kernel do sistema operacional terá que gerenciar 1000 entidades independentes de agendamento. Quando as threads bloquearem/desbloquearem no mutex compartilhado, o SO terá que realizar milhares de **trocas de contexto em espaço de kernel** (Kernel Context Switches) por segundo. Cada troca exige transição de espaço de usuário para espaço de kernel via interrupções de hardware, salvando os registradores da CPU, o que sobrecarrega a CPU e reduz a taxa de transferência real (*throughput*).
   - **Em Go (goroutines)**: O escalonador do Go (conhecido como *Work-Stealing Scheduler*) gerencia as 1000 goroutines em espaço de usuário, mapeando-as sobre um número fixo de threads do kernel (geralmente equivalente ao número de núcleos de CPU disponíveis, por exemplo, 8 ou 12). A troca de contexto entre goroutines é resolvida puramente em espaço de usuário sem envolver o sistema operacional. O SO enxerga apenas 8 ou 12 threads ativas, mantendo o consumo de recursos do escalonador do kernel extremamente baixo e constante.

3. **Gerenciamento de Descritores de Arquivo e Primitivos**:
   - As pthreads dependem do kernel do Linux para manter o controle de estados através de primitivos do sistema (`futex`). A criação excessiva de threads pode esgotar o limite do sistema para identificadores de processos (`PID/TID limit` do sistema operacional). Em contrapartida, as goroutines são estruturas puramente em memória RAM do espaço de usuário do Go, invisíveis para a tabela de tarefas do Kernel do SO.

---

## 6. Conclusão

A comparação prática demonstra a evolução dos paradigmas de concorrência. Embora a biblioteca `pthreads` em C ofereça o máximo desempenho bruto possível de hardware (uma vez que não há um runtime intermediário), ela exige um controle de baixo nível extremamente rigoroso e é ineficiente na escala de criação de threads devido ao seu forte acoplamento com o modelo de processos do SO. 

A abordagem de Go (CSP/goroutines) simplifica a construção de sistemas concorrentes massivos, oferecendo canais seguros sob tipagem estática e provando que a passagem de mensagens com threads leves é a solução mais escalável e de menor pegada de recursos para o sistema operacional.
