#include <stdio.h>
#include <pthread.h>
#include <unistd.h>

#define NUM_THREADS 2
#define INCREMENTS_PER_THREAD 500000000

// Variável compartilhada por todos os threads (volatile para impedir que o compilador otimize o loop)
volatile long long counter = 0;
volatile int active_threads = NUM_THREADS;

// Função executada concorrentemente pelos threads
void* increment_counter(void* arg) {
    (void)arg; // Evita warning de parâmetro não utilizado
    for (int i = 0; i < INCREMENTS_PER_THREAD; i++) {
        counter++; // Operação não atômica (Leitura -> Modificação -> Escrita)
    }
    __sync_fetch_and_sub(&active_threads, 1);
    return NULL;
}

int main() {
    // Desabilitar buffering do stdout para garantir transmissão instantânea via pipe
    setvbuf(stdout, NULL, _IONBF, 0);
    
    pthread_t threads[NUM_THREADS];
    
    printf("\033[1;36m=== Demonstração de Condição de Corrida (Race Condition) ===\033[0m\n");
    printf("Criando %d threads. Cada uma tentará incrementar o contador compartilhado %d vezes.\n", 
           NUM_THREADS, INCREMENTS_PER_THREAD);
    printf("Valor final esperado (caso não houvesse condição de corrida): \033[1;32m%lld\033[0m\n\n", 
           (long long)NUM_THREADS * INCREMENTS_PER_THREAD);
    
    // Criação dos threads
    for (int i = 0; i < NUM_THREADS; i++) {
        if (pthread_create(&threads[i], NULL, increment_counter, NULL) != 0) {
            perror("Erro ao criar thread");
            return 1;
        }
    }
    
    // Monitoramento do progresso em tempo real
    while (active_threads > 0) {
        printf("Valor parcial real: %lld\n", counter);
        usleep(50 * 1000); // 50ms
    }
    
    // Aguarda a finalização dos threads
    for (int i = 0; i < NUM_THREADS; i++) {
        pthread_join(threads[i], NULL);
    }
    
    printf("Execução concluída.\n");
    printf("Valor final real obtido no contador: \033[1;31m%lld\033[0m\n", counter);
    
    long long lost = ((long long)NUM_THREADS * INCREMENTS_PER_THREAD) - counter;
    if (lost > 0) {
        printf("Incrementos perdidos devido à falta de sincronização: \033[1;31m%lld\033[0m (%.2f%% de perda)\n", 
               lost, (double)lost / ((long long)NUM_THREADS * INCREMENTS_PER_THREAD) * 100.0);
        printf("\n\033[1;33mExplicação:\033[0m O incremento `counter++` é compilado em múltiplas instruções assembly:\n");
        printf("  1. Carregar valor de `counter` da memória RAM para um registrador da CPU.\n");
        printf("  2. Somar 1 ao registrador.\n");
        printf("  3. Salvar o novo valor de volta na memória RAM.\n");
        printf("Quando as threads rodam concorrentemente, o escalonador do SO pode interromper a Thread 1\n");
        printf("após o passo 1 ou 2. A Thread 2 faz o processo todo, e então a Thread 1 retoma, salvando\n");
        printf("seu valor defasado. Isso causa a perda de incrementos.\n");
    } else {
        printf("\033[1;35mNenhum incremento perdido nesta execução. Tente rodar o programa novamente!\033[0m\n");
    }
    
    return 0;
}
