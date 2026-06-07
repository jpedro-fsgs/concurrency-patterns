#include <stdio.h>
#include <stdlib.h>
#include <pthread.h>
#include <unistd.h>

#define BUFFER_SIZE 5

int buffer[BUFFER_SIZE];
int in = 0;
int out = 0;
int count = 0;

pthread_mutex_t mutex;
pthread_cond_t cond_full;
pthread_cond_t cond_empty;

// PRODUTOR (Causa Deadlock porque NÃO SINALIZA que o buffer tem dados)
void* producer(void* arg) {
    (void)arg;
    int item = 1;
    while (1) {
        pthread_mutex_lock(&mutex);
        
        // Se o buffer estiver cheio, o produtor dorme
        while (count == BUFFER_SIZE) {
            printf("\033[1;31m[PRODUTOR] Buffer CHEIO. Esperando espaço...\033[0m\n");
            pthread_cond_wait(&cond_full, &mutex);
        }
        
        // Produz o item
        buffer[in] = item;
        printf("\033[1;32m[PRODUTOR] Produziu item %d no índice %d (Total no buffer: %d)\033[0m\n", item, in, count + 1);
        in = (in + 1) % BUFFER_SIZE;
        count++;
        item++;
        
        // ERRO PROPOSITAL: Esquecemos de sinalizar cond_empty para acordar o consumidor!
        // pthread_cond_signal(&cond_empty); 
        
        pthread_mutex_unlock(&mutex);
        usleep(200000); // Dorme 200ms
    }
    return NULL;
}

// CONSUMIDOR (Causa Deadlock porque espera por dados que nunca serão sinalizados)
void* consumer(void* arg) {
    (void)arg;
    while (1) {
        pthread_mutex_lock(&mutex);
        
        // Se o buffer estiver vazio, o consumidor dorme
        while (count == 0) {
            printf("\033[1;34m[CONSUMIDOR] Buffer VAZIO. Esperando itens...\033[0m\n");
            pthread_cond_wait(&cond_empty, &mutex);
        }
        
        // Consome o item
        int item = buffer[out];
        printf("\033[1;34m[CONSUMIDOR] Consumiu item %d do índice %d (Total no buffer: %d)\033[0m\n", item, out, count - 1);
        out = (out + 1) % BUFFER_SIZE;
        count--;
        
        // ERRO PROPOSITAL (secundário): Não sinalizar cond_full também impediria o produtor se ele estivesse bloqueado.
        // pthread_cond_signal(&cond_full);
        
        pthread_mutex_unlock(&mutex);
        usleep(400000); // Dorme 400ms (mais lento que produtor para encher o buffer rapidamente)
    }
    return NULL;
}

int main() {
    // Desabilitar buffering do stdout para garantir transmissão instantânea via pipe
    setvbuf(stdout, NULL, _IONBF, 0);
    
    pthread_t prod_thread, cons_thread;
    
    printf("\033[1;36m=== Demonstração de Deadlock em C (Travamento Silencioso) ===\033[0m\n");
    printf("Tamanho do Buffer Circular: %d\n", BUFFER_SIZE);
    printf("O Produtor é mais rápido e o Consumidor iniciará em modo de espera.\n");
    printf("Observe como o programa vai travar de forma silenciosa...\n\n");
    
    pthread_mutex_init(&mutex, NULL);
    pthread_cond_init(&cond_full, NULL);
    pthread_cond_init(&cond_empty, NULL);
    
    // Cria os threads
    pthread_create(&cons_thread, NULL, consumer, NULL);
    sleep(1); // Garante que o consumidor comece primeiro e fique esperando (count == 0)
    
    pthread_create(&prod_thread, NULL, producer, NULL);
    
    // Aguarda (na verdade, vai travar e nunca retornará aqui)
    pthread_join(cons_thread, NULL);
    pthread_join(prod_thread, NULL);
    
    // Destrói recursos (nunca executado nesta demonstração)
    pthread_mutex_destroy(&mutex);
    pthread_cond_destroy(&cond_full);
    pthread_cond_destroy(&cond_empty);
    
    return 0;
}
