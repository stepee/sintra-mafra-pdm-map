"""Shared helpers: normalise official features into the map's compact format."""
# official designation -> (class, map group)
SINTRA = {
 'Espaços Centrais':('U','central'),'Espaços Habitacionais 1':('U','housing'),'Espaços Habitacionais 2':('U','housing'),
 'Espaços Urbanos de Baixa Densidade':('U','lowdens'),'Espaços de Atividades Económicas':('U','economic'),
 'Espaços de Uso Especial - Equipamentos':('U','facility'),'Espaços de Uso Especial - Infraestruturas Estruturantes':('U','facility'),
 'Espaços de Uso Especial - Espaços Turísticos':('U','tourism'),'Espaços Verdes Urbanos':('U','green'),
 'Espaços Agrícolas':('R','farm'),'Espaços Florestais 1':('R','forest'),'Espaços Florestais 2':('R','forest'),
 'Espaços Naturais 1':('R','nature'),'Espaços Naturais 2':('R','nature'),'Espaços Naturais 3':('R','nature'),
 'Espaços de Equipamentos e Infraestruturas':('R','facility'),'Espaços de Atividade Industriais':('R','economic'),
 'Espaços de Ocupação Turística':('R','tourism'),'Aglomerados Rurais':('R','village'),
 'Espaços de Exploração de Recursos Geológicos':('R','quarry'),
}
MAFRA = {
 'Solo urbano - Espaços habitacionais - Áreas a estruturar':('U','tostructure'),
 'Solo urbano - Espaços habitacionais - Áreas consolidadas':('U','housing'),
 'Solo urbano - Espaços habitacionais - Áreas consolidadas de valor patrimonial':('U','central'),
 'Solo urbano - Espaços verdes':('U','green'),
 'Solo urbano - Espaços de uso especial - Áreas de equipamentos':('U','facility'),
 'Solo urbano - Espaços de uso especial - Áreas de infraestruturas':('U','facility'),
 'Solo urbano - Espaços de atividades económicas - Áreas consolidadas':('U','economic'),
 'Solo urbano - Espaços de atividades económicas - Áreas a estruturar':('U','econstructure'),
 'Solo rústico - Espaços agrícolas complementares':('R','farm'),'Solo rústico - Espaços agrícolas de produção':('R','farm'),
 'Solo rústico - Espaços naturais e paisagísticos':('R','nature'),'Solo rústico - Aglomerados rurais':('R','village'),
 'Solo rústico - Áreas de edificação dispersa':('R','village'),'Solo rústico - Espaços florestais':('R','forest'),
 'Solo rústico - Espaços destinados a equipamentos, infraestruturas e outras estruturas ou ocupações':('R','facility'),
 'Solo rústico - Espaços de atividades industriais':('R','economic'),
 'Solo rústico - Espaços de exploração de recursos energéticos e geológicos':('R','quarry'),
}

def rounded(c, n=6):  # 6 decimals is about 0.1 m
    return [round(c[0], n), round(c[1], n)] if isinstance(c[0], (int, float)) else [rounded(x, n) for x in c]

def normalise(features, municipality):
    """Raises KeyError on a designation we have never seen, so nothing is silently mis-coloured."""
    table = SINTRA if municipality == 'Sintra' else MAFRA
    out = []
    for f in features:
        p, g = f['properties'], f['geometry']
        name = p['Descricao'] if municipality == 'Sintra' else p['Designacao_PlantaOrdenamento']
        cls, group = table[name]
        out.append({'type': 'Feature', 'properties': {'d': name, 'c': cls, 'g': group},
                    'geometry': {'type': g['type'], 'coordinates': rounded(g['coordinates'])}})
    return out
