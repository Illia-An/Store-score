def add_months(year: int, month: int, n: int) -> tuple[int, int]:
    """
    Return the (year, month) tuple n months after the given year and month.

    Args:
        year (int): Starting year
        month (int): Starting month (1-12)
        n (int): Number of months to add (can be positive or negative)

    Returns:
        tuple[int, int]: (new_year, new_month)
    """
    total_months = year * 12 + (month - 1) + n  # convert to 0-based months
    new_year = total_months // 12
    new_month = total_months % 12 + 1           # back to 1-based month
    return new_year, new_month
