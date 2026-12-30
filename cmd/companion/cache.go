package main

import (
	"os"
	"sync"
	"time"
)

// fileCache keeps a value derived from a file until its size or modification
// time changes.
type fileCache[T any] struct {
	sync.Mutex
	entries map[string]fileEntry[T]
}

type fileEntry[T any] struct {
	size  int64
	mtime time.Time
	value T
}

func (c *fileCache[T]) get(path string, load func(path string) (T, error)) (T, error) {
	c.Lock()
	defer c.Unlock()
	info, err := os.Stat(path)
	if err != nil {
		var zero T
		return zero, err
	}
	if e, ok := c.entries[path]; ok && e.size == info.Size() && e.mtime.Equal(info.ModTime()) {
		return e.value, nil
	}
	value, err := load(path)
	if err != nil {
		return value, err
	}
	if c.entries == nil {
		c.entries = map[string]fileEntry[T]{}
	}
	c.entries[path] = fileEntry[T]{info.Size(), info.ModTime(), value}
	return value, nil
}

// brief keeps a value for a short time.
type brief[T any] struct {
	sync.Mutex
	value T
	until time.Time
}

func (b *brief[T]) get(age time.Duration, load func() T) T {
	b.Lock()
	defer b.Unlock()
	if !time.Now().Before(b.until) {
		b.value = load()
		b.until = time.Now().Add(age)
	}
	return b.value
}
