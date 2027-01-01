package roverd

func clamp[T int | float64](value, low, high T) T {
	return max(low, min(high, value))
}
