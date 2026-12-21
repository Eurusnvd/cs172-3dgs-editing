const roomExperiment = {
  "original": 579079,
  "shared": 59,
  "minIou": 0.7,
  "depthLimit": 0.08,
  "retryIou": 0.9,
  "objects": [
    {
      "trials": [
        {
          "method": "robust_depth_sim3",
          "views": {
            "center": {
              "iou": 0.867593,
              "depthError": 0.013598
            },
            "left": {
              "iou": 0.88935,
              "depthError": 0.014445
            },
            "right": {
              "iou": 0.85998,
              "depthError": 0.012632
            }
          },
          "minIou": 0.85998,
          "maxDepthError": 0.014445
        },
        {
          "method": "projective",
          "views": {
            "center": {
              "iou": 0.930974,
              "depthError": 0.028703
            },
            "left": {
              "iou": 0.918486,
              "depthError": 0.028977
            },
            "right": {
              "iou": 0.913565,
              "depthError": 0.026899
            }
          },
          "minIou": 0.913565,
          "maxDepthError": 0.028977
        }
      ],
      "chosen": "projective",
      "name": "left_armchair",
      "bit": 1,
      "selected": 62295,
      "removed": 58130,
      "added": 262144,
      "approved": true
    },
    {
      "trials": [
        {
          "method": "robust_depth_sim3",
          "views": {
            "center": {
              "iou": 0.741188,
              "depthError": 0.013027
            },
            "left": {
              "iou": 0.658113,
              "depthError": 0.011405
            },
            "right": {
              "iou": 0.745634,
              "depthError": 0.013658
            }
          },
          "minIou": 0.658113,
          "maxDepthError": 0.013658
        },
        {
          "method": "projective",
          "views": {
            "center": {
              "iou": 0.782482,
              "depthError": 0.022688
            },
            "left": {
              "iou": 0.755014,
              "depthError": 0.022663
            },
            "right": {
              "iou": 0.749437,
              "depthError": 0.021684
            }
          },
          "minIou": 0.749437,
          "maxDepthError": 0.022688
        }
      ],
      "chosen": "projective",
      "name": "draped_table",
      "bit": 2,
      "selected": 44690,
      "removed": 44631,
      "added": 262144,
      "approved": true
    },
    {
      "trials": [
        {
          "method": "robust_depth_sim3",
          "views": {
            "center": {
              "iou": 0.741669,
              "depthError": 0.009145
            },
            "left": {
              "iou": 0.750897,
              "depthError": 0.008964
            },
            "right": {
              "iou": 0.769173,
              "depthError": 0.009413
            }
          },
          "minIou": 0.741669,
          "maxDepthError": 0.009413
        },
        {
          "method": "projective",
          "views": {
            "center": {
              "iou": 0.813071,
              "depthError": 0.010498
            },
            "left": {
              "iou": 0.796801,
              "depthError": 0.010231
            },
            "right": {
              "iou": 0.841254,
              "depthError": 0.010634
            }
          },
          "minIou": 0.796801,
          "maxDepthError": 0.010634
        }
      ],
      "chosen": "projective",
      "name": "right_armchair",
      "bit": 4,
      "selected": 37170,
      "removed": 34728,
      "added": 262144,
      "approved": true
    }
  ],
  "states": {
    "0": {
      "retained": 579079,
      "total": 579079,
      "gaps": [
        {
          "center": 0,
          "left": 0,
          "right": 0
        }
      ]
    },
    "1": {
      "retained": 520978,
      "total": 783122,
      "gaps": [
        {
          "center": 0,
          "left": 38,
          "right": 0
        },
        {
          "center": 0,
          "left": 0,
          "right": 0
        }
      ]
    },
    "2": {
      "retained": 539074,
      "total": 801218,
      "gaps": [
        {
          "center": 4364,
          "left": 4822,
          "right": 5071
        },
        {
          "center": 0,
          "left": 0,
          "right": 0
        }
      ]
    },
    "3": {
      "retained": 480973,
      "total": 1005261,
      "gaps": [
        {
          "center": 4364,
          "left": 4860,
          "right": 5071
        },
        {
          "center": 0,
          "left": 0,
          "right": 0
        }
      ]
    },
    "4": {
      "retained": 544756,
      "total": 806900,
      "gaps": [
        {
          "center": 447,
          "left": 147,
          "right": 270
        },
        {
          "center": 0,
          "left": 6,
          "right": 1
        }
      ]
    },
    "5": {
      "retained": 486655,
      "total": 1010943,
      "gaps": [
        {
          "center": 447,
          "left": 185,
          "right": 270
        },
        {
          "center": 0,
          "left": 6,
          "right": 1
        }
      ]
    },
    "6": {
      "retained": 504720,
      "total": 1029008,
      "gaps": [
        {
          "center": 4737,
          "left": 4967,
          "right": 5334
        },
        {
          "center": 0,
          "left": 6,
          "right": 1
        }
      ]
    },
    "7": {
      "retained": 446619,
      "total": 1233051,
      "gaps": [
        {
          "center": 4737,
          "left": 5005,
          "right": 5334
        },
        {
          "center": 0,
          "left": 6,
          "right": 1
        }
      ]
    }
  },
  "retained": 446619,
  "total": 1233051,
  "state": 7
};
