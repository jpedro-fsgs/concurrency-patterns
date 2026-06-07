#include <stdio.h>
#include <stdlib.h>
#include <pthread.h>
#include <unistd.h>
#include <time.h>

#define BUFFER_SIZE 5
#define TOTAL_ITEMS 15

int buffer[BUFFER_SIZE];
int in = 0;
int out = 0;
int count = 0;
int finished = 0; // Sinaliza fim da produção

pthread_mutex_t mutex;
pthread_cond_t cond_full;
pthread_cond_t cond_empty;

// Função do Produtor
void* producer(void* arg) {
    (void)arg;
    int item = 1;
    while (item <= TOTAL_ITEMS) {
        pthread_mutex_lock(&mutex);
        
        // Sincronização de Cooperação: espera espaço se estiver cheio
        while (count == BUFFER_SIZE) {
            printf("\033[1;31m[PRODUTOR] Buffer CHEIO. Esperando espaço...\033[0m\n");
            pthread_cond_wait(&cond_full, &mutex);
        }
        
        // Seção Crítica (Sincronização de Competição garantida pelo mutex)
        buffer[in] = item;
        printf("\033[1;32m[PRODUTOR] Produziu item %d no índice %d (Buffer atual: %d/%d)\033[0m\n", 
               item, in, count + 1, BUFFER_SIZE);
        in = (in + 1) % BUFFER_SIZE;
        count++;
        item++;
        
        // Sincronização de Cooperação: acorda o consumidor
        pthread_cond_signal(&cond_empty);
        
        pthread_mutex_unlock(&mutex);
        
        // Simula tempo de produção (entre 200ms e 400ms)
        usleep((200 + rand() % 200) * 1000);
    }
    
    // Sinaliza o término para os consumidores
    pthread_mutex_lock(&mutex);
    finished = 1;
    pthread_cond_broadcast(&cond_empty); // Acorda todos os consumidores suspensos
    pthread_mutex_unlock(&mutex);
    
    printf("\033[1;32m[PRODUTOR] Fim da produção. Saindo...\033[0m\n");
    return NULL;
}

// Função do Consumidor
void* consumer(void* arg) {
    long id = (long)arg;
    while (1) {
        pthread_mutex_lock(&mutex);
        
        // Sincronização de Cooperação: espera itens se estiver vazio e não terminou
        while (count == 0 && !finished) {
            printf("\033[1;33m[CONSUMIDOR %ld] Buffer VAZIO. Esperando itens...\033[0m\n", id);
            pthread_cond_wait(&cond_empty, &mutex);
        }
        
        // Condição de saída: produção acabou e buffer está vazio
        if (count == 0 && finished) {
            pthread_mutex_unlock(&mutex);
            break;
        }
        
        // Seção Crítica (Sincronização de Competição garantida pelo mutex)
        int item = buffer[out];
        printf("\033[1;34m[CONSUMIDOR %ld] Consumiu item %d do índice %d (Buffer atual: %d/%d)\033[0m\n", 
               id, item, out, count - 1, BUFFER_SIZE);
        out = (out + 1) % BUFFER_SIZE;
        count--;
        
        // Sincronização de Cooperação: acorda o produtor
        pthread_cond_signal(&cond_full);
        
        pthread_mutex_unlock(&mutex);
        
        // Simula tempo de consumo (entre 1500ms e 2500ms)
        usleep((1500 + rand() % 1000) * 1000);
    }
    
    printf("\033[1;34m[CONSUMIDOR %ld] Sem mais itens. Saindo...\033[0m\n", id);
    return NULL;
}

int main() {
    // Desabilitar buffering do stdout para garantir transmissão instantânea via pipe
    setvbuf(stdout, NULL, _IONBF, 0);
    
    pthread_t prod_thread, cons_thread1, cons_thread2;
    srand(time(NULL));
    
    printf("\033[1;36m=== Produtor-Consumidor Correto em C ===\033[0m\n");
    printf("Tamanho do Buffer Circular: %d | Total de itens: %d\n", BUFFER_SIZE, TOTAL_ITEMS);
    printf("Demonstrando 1 Produtor e 2 Consumidores trabalhando concorrentemente.\n\n");
    
    // Inicialização dos primitivos de sincronização
    pthread_mutex_init(&mutex, NULL);
    pthread_cond_init(&cond_full, NULL);
    pthread_cond_init(&cond_empty, NULL);
    
    // Criação dos threads
    pthread_create(&prod_thread, NULL, producer, NULL);
    pthread_create(&cons_thread1, NULL, consumer, (void*)1);
    pthread_create(&cons_thread2, NULL, consumer, (void*)2);
    
    // Aguarda finalização de todos
    pthread_join(prod_thread, NULL);
    pthread_join(cons_thread1, NULL);
    pthread_join(cons_thread2, NULL);
    
    // Destruição dos recursos de sincronização
    pthread_mutex_destroy(&mutex);
    pthread_cond_destroy(&cond_full);
    pthread_cond_destroy(&cond_empty);
    
    printf("\n\033[1;32mApresentação terminada. Recursos liberados e sem deadlocks!\033[0m\n");
    return 0;
}
