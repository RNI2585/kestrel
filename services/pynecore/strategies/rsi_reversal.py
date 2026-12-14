"""
@pyne
"""
from pynecore.lib import close, input, script, strategy, ta


@script.strategy("RSI reversal", initial_capital=10_000, commission_value=1)
def main(
    length=input.int(14, "Length"),
    oversold=input.int(30, "Oversold"),
    overbought=input.int(70, "Overbought"),
):
    momentum = ta.rsi(close, length)
    if ta.crossover(momentum, oversold):
        strategy.entry("long", strategy.long)
    if ta.crossunder(momentum, overbought):
        strategy.close("long")
