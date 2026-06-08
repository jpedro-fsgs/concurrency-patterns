package main

import (
	"fmt"
	"time"
)

func main() {
	fmt.Println("\033[1;36m=== Demonstração de Deadlock em Go (Detecção Automática) ===\033[0m")
	fmt.Println("Diferente do C (que trava em silêncio), o runtime de Go analisa o estado global")
	fmt.Println("e encerra a execução se não houver goroutines ativas para desbloquear o sistema.")
	fmt.Println("Iniciando simulação...")

	ch := make(chan int) // Canal síncrono (sem buffer)

	// Goroutine Consumidora: tenta ler de um canal vazio
	go func() {
		fmt.Println("\033[1;34m[Consumidor] Tentando ler do canal (bloqueia até haver produtor)...\033[0m")
		item := <-ch
		fmt.Println("[Consumidor] Consumiu:", item)
	}()

	time.Sleep(500 * time.Millisecond)

	// Thread Main (Produtora): tenta ler de um outro canal vazio
	// Agora, ambas as goroutines do sistema estão esperando por dados que nunca chegarão.
	fmt.Println("\033[1;31m[Main] Bloqueando a thread principal. Nenhuma goroutine poderá prosseguir!\033[0m")
	
	deadlockChan := make(chan string)
	<-deadlockChan // Travamento total! O runtime do Go vai detectar e causar panic instantaneamente.
}
