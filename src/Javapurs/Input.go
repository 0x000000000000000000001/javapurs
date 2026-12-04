package Javapurs_Input

import (
	"os"
	"strconv"
)

func ReadConcurrency() int64 {
	configured := os.Getenv("GOPURS_JOBS")
	if configured == "" {
		return 1
	}
	for i := 0; i < len(configured); i++ {
		if configured[i] < '0' || configured[i] > '9' {
			return 1
		}
	}
	jobs, err := strconv.ParseInt(configured, 10, 64)
	if err != nil || jobs < 1 || jobs > 64 {
		return 1
	}
	return jobs
}
