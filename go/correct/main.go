package main

import (
	"fmt"
	"math/rand"
	"sync"
	"time"
)

const (
	bufferSize = 5
	totalItems = 15
)

// Produtor envia itens para um canal de escrita
func producer(buffer chan<- int, wg *sync.WaitGroup) {
	defer wg.Done()
	defer close(buffer) // Fecha o canal ao terminar, avisando os consumidores

	for item := 1; item <= totalItems; item++ {
		// O envio bloqueia naturalmente se o canal estiver cheio (Cooperação)
		// O canal garante exclusão mútua sob o capô (Competição)
		buffer <- item
		fmt.Printf("\033[1;32m[PRODUTOR] Produziu item %d (Buffer atual: %d/%d)\033[0m\n", 
			item, len(buffer), bufferSize)

		// Simula tempo de produção (entre 200ms e 400ms)
		time.Sleep(time.Duration(200+rand.Intn(200)) * time.Millisecond)
	}
	fmt.Println("\033[1;32m[PRODUTOR] Fim da produção. Canal fechado!\033[0m")
}

// Consumidores lêem do canal até que seja fechado e esvaziado
func consumer(id int, buffer <-chan int, wg *sync.WaitGroup) {
	defer wg.Done()

	// O loop 'range' consome até o canal ser fechado E esvaziado de forma segura
	for item := range buffer {
		fmt.Printf("\033[1;34m[CONSUMIDOR %d] Consumiu item %d (Buffer atual: %d/%d)\033[0m\n", 
			id, item, len(buffer), bufferSize)

		// Simula tempo de consumo (entre 1500ms e 2500ms)
		time.Sleep(time.Duration(1500+rand.Intn(1000)) * time.Millisecond)
	}
	fmt.Printf("\033[1;34m[CONSUMIDOR %d] Canal vazio e fechado. Saindo...\033[0m\n", id)
}

func main() {
	fmt.Println("\033[1;36m=== Produtor-Consumidor Correto em Go (CSP) ===\033[0m")
	fmt.Println("Capacidade do Canal (Buffer Circular):", bufferSize, "| Total de itens:", totalItems)
	fmt.Println("Demonstrando 1 Produtor e 2 Consumidores trabalhando concorrentemente.")
	fmt.Println("A sincronização é implícita via passagem de mensagens (channels).")

	// Cria o canal com buffer que age como o buffer circular
	buffer := make(chan int, bufferSize)
	var wg sync.WaitGroup

	// Cria as Goroutines
	wg.Add(1)
	go producer(buffer, &wg)

	wg.Add(2)
	go consumer(1, buffer, &wg)
	go consumer(2, buffer, &wg)

	// Aguarda a finalização das tarefas
	wg.Wait()

	fmt.Println("\n\033[1;32mApresentação terminada. Tudo executado em harmonia e sem mutexes!\033[0m")
}
