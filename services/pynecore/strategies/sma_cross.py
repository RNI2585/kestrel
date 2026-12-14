"""
@pyne
"""
from pynecore.lib import close, input, script, strategy, ta


@script.strategy("SMA crossover", initial_capital=10_000, commission_value=1)
def main(fast=input.int(9, "Fast SMA"), slow=input.int(21, "Slow SMA")):
    fast_ma = ta.sma(close, fast)
    slow_ma = ta.sma(close, slow)
    if ta.crossover(fast_ma, slow_ma):
        strategy.entry("long", strategy.long)
    if ta.crossunder(fast_ma, slow_ma):
        strategy.close("long")
