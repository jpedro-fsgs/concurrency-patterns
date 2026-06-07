CC = gcc
CFLAGS = -Wall -Wextra -pthread -O2

BINS = race_condition producer_consumer producer_consumer_deadlock

all: $(BINS)

race_condition: race_condition.c
	$(CC) $(CFLAGS) -o race_condition race_condition.c

producer_consumer: producer_consumer.c
	$(CC) $(CFLAGS) -o producer_consumer producer_consumer.c

producer_consumer_deadlock: producer_consumer_deadlock.c
	$(CC) $(CFLAGS) -o producer_consumer_deadlock producer_consumer_deadlock.c

clean:
	rm -f $(BINS)
