"""Small fully convolutional name reader used alongside the general TrOCR line reader."""

from torch import nn


def conv(a, b, kernel=3, stride=1, padding=1):
    return nn.Sequential(
        nn.Conv2d(a, b, kernel, stride, padding, bias=False),
        nn.BatchNorm2d(b),
        nn.ReLU(inplace=True),
    )


class Context(nn.Module):
    def __init__(self, c, dilation):
        super().__init__()
        self.layers = nn.Sequential(
            nn.Conv2d(c, c, (1, 3), padding=(0, dilation), dilation=(1, dilation), bias=False),
            nn.BatchNorm2d(c),
            nn.ReLU(inplace=True),
            nn.Dropout(0.10),
            nn.Conv2d(c, c, (1, 3), padding=(0, 1), bias=False),
            nn.BatchNorm2d(c),
        )
        nn.init.constant_(self.layers[-1].weight, 0.3)

    def forward(self, x):
        return (x + self.layers(x)).relu()


class NameNet(nn.Module):
    def __init__(self, symbols):
        super().__init__()
        self.layers = nn.Sequential(
            conv(1, 16, 5, 2, 2),
            conv(16, 32, 3, 2),
            conv(32, 48),
            conv(48, 64, 3, (2, 1)),
            conv(64, 96, 3, 1, (0, 1)),
            Context(96, 1),
            Context(96, 2),
            Context(96, 4),
            Context(96, 1),
            nn.Dropout(0.12),
            nn.Conv2d(96, symbols, 1),
        )
        self.layers[-1].bias.data[0] = 2.0

    def forward(self, x):
        return self.layers(x).squeeze(2).transpose(1, 2)
